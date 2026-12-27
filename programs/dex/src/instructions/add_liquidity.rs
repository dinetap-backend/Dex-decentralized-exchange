use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};

use crate::{
    constants::*, error::DexError, events::LiquidityAdded, instructions::check_deadline,
    math::quote_deposit, pool_signer_seeds, state::Pool,
};

#[event_cpi]
#[derive(Accounts)]
pub struct AddLiquidity<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [POOL_SEED, pool.mint_a.as_ref(), pool.mint_b.as_ref()],
        bump = pool.bump,
        has_one = vault_a,
        has_one = vault_b,
        has_one = lp_mint
    )]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut)]
    pub vault_a: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub vault_b: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub lp_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = pool.mint_a, token::authority = user)]
    pub user_token_a: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pool.mint_b, token::authority = user)]
    pub user_token_b: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = lp_mint, token::authority = user)]
    pub user_lp: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// `min_lp` alone is enough slippage protection: LP units track sqrt(a * b), and
/// both amounts are capped, so a skewed price always lowers the LP received.
pub fn handle_add_liquidity(
    ctx: Context<AddLiquidity>,
    max_a: u64,
    max_b: u64,
    min_lp: u64,
    deadline: i64,
) -> Result<()> {
    check_deadline(deadline)?;

    let pool = &mut ctx.accounts.pool;
    let quote = quote_deposit(max_a, max_b, pool.reserve_a, pool.reserve_b, pool.lp_supply)?;
    require_gte!(quote.lp_minted, min_lp, DexError::SlippageExceeded);

    pool.reserve_a = pool
        .reserve_a
        .checked_add(quote.amount_a)
        .ok_or(DexError::MathOverflow)?;
    pool.reserve_b = pool
        .reserve_b
        .checked_add(quote.amount_b)
        .ok_or(DexError::MathOverflow)?;
    pool.lp_supply = quote.lp_supply;

    let accounts = &ctx.accounts;
    for (from, to, amount) in [
        (&accounts.user_token_a, &accounts.vault_a, quote.amount_a),
        (&accounts.user_token_b, &accounts.vault_b, quote.amount_b),
    ] {
        token::transfer(
            CpiContext::new(
                accounts.token_program.key(),
                Transfer {
                    from: from.to_account_info(),
                    to: to.to_account_info(),
                    authority: accounts.user.to_account_info(),
                },
            ),
            amount,
        )?;
    }
    token::mint_to(
        CpiContext::new_with_signer(
            accounts.token_program.key(),
            MintTo {
                mint: accounts.lp_mint.to_account_info(),
                to: accounts.user_lp.to_account_info(),
                authority: accounts.pool.to_account_info(),
            },
            pool_signer_seeds!(accounts.pool),
        ),
        quote.lp_minted,
    )?;

    emit_cpi!(LiquidityAdded {
        pool: ctx.accounts.pool.key(),
        user: ctx.accounts.user.key(),
        amount_a: quote.amount_a,
        amount_b: quote.amount_b,
        lp_minted: quote.lp_minted,
        reserve_a: ctx.accounts.pool.reserve_a,
        reserve_b: ctx.accounts.pool.reserve_b,
        lp_supply: ctx.accounts.pool.lp_supply,
    });
    Ok(())
}
