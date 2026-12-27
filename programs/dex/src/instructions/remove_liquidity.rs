use anchor_lang::prelude::*;
use anchor_spl::token::{self, Burn, Mint, Token, TokenAccount, Transfer};

use crate::{
    constants::*, error::DexError, events::LiquidityRemoved, instructions::check_deadline,
    math::quote_withdraw, pool_signer_seeds, state::Pool,
};

#[event_cpi]
#[derive(Accounts)]
pub struct RemoveLiquidity<'info> {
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

pub fn handle_remove_liquidity(
    ctx: Context<RemoveLiquidity>,
    lp_amount: u64,
    min_a: u64,
    min_b: u64,
    deadline: i64,
) -> Result<()> {
    check_deadline(deadline)?;

    let pool = &mut ctx.accounts.pool;
    let (amount_a, amount_b) =
        quote_withdraw(lp_amount, pool.reserve_a, pool.reserve_b, pool.lp_supply)?;
    require!(
        amount_a >= min_a && amount_b >= min_b,
        DexError::SlippageExceeded
    );

    pool.reserve_a = pool
        .reserve_a
        .checked_sub(amount_a)
        .ok_or(DexError::MathOverflow)?;
    pool.reserve_b = pool
        .reserve_b
        .checked_sub(amount_b)
        .ok_or(DexError::MathOverflow)?;
    pool.lp_supply = pool
        .lp_supply
        .checked_sub(lp_amount)
        .ok_or(DexError::MathOverflow)?;

    let accounts = &ctx.accounts;
    token::burn(
        CpiContext::new(
            accounts.token_program.key(),
            Burn {
                mint: accounts.lp_mint.to_account_info(),
                from: accounts.user_lp.to_account_info(),
                authority: accounts.user.to_account_info(),
            },
        ),
        lp_amount,
    )?;
    for (from, to, amount) in [
        (&accounts.vault_a, &accounts.user_token_a, amount_a),
        (&accounts.vault_b, &accounts.user_token_b, amount_b),
    ] {
        token::transfer(
            CpiContext::new_with_signer(
                accounts.token_program.key(),
                Transfer {
                    from: from.to_account_info(),
                    to: to.to_account_info(),
                    authority: accounts.pool.to_account_info(),
                },
                pool_signer_seeds!(accounts.pool),
            ),
            amount,
        )?;
    }

    emit_cpi!(LiquidityRemoved {
        pool: ctx.accounts.pool.key(),
        user: ctx.accounts.user.key(),
        amount_a,
        amount_b,
        lp_burned: lp_amount,
        reserve_a: ctx.accounts.pool.reserve_a,
        reserve_b: ctx.accounts.pool.reserve_b,
        lp_supply: ctx.accounts.pool.lp_supply,
    });
    Ok(())
}
