use anchor_lang::prelude::*;
use anchor_spl::token::{self, Token, TokenAccount, Transfer};

use crate::{
    constants::*, error::DexError, events::Swapped, instructions::check_deadline, math::quote_swap,
    pool_signer_seeds, state::Pool,
};

#[event_cpi]
#[derive(Accounts)]
pub struct Swap<'info> {
    pub user: Signer<'info>,
    #[account(
        mut,
        seeds = [POOL_SEED, pool.mint_a.as_ref(), pool.mint_b.as_ref()],
        bump = pool.bump,
        has_one = vault_a,
        has_one = vault_b
    )]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut)]
    pub vault_a: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub vault_b: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pool.mint_a, token::authority = user)]
    pub user_token_a: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = pool.mint_b, token::authority = user)]
    pub user_token_b: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

pub fn handle_swap(
    ctx: Context<Swap>,
    amount_in: u64,
    min_amount_out: u64,
    a_to_b: bool,
    deadline: i64,
) -> Result<()> {
    check_deadline(deadline)?;

    let pool = &mut ctx.accounts.pool;
    let (reserve_in, reserve_out) = if a_to_b {
        (pool.reserve_a, pool.reserve_b)
    } else {
        (pool.reserve_b, pool.reserve_a)
    };
    let quote = quote_swap(amount_in, reserve_in, reserve_out, pool.fee_bps)?;
    require_gte!(quote.amount_out, min_amount_out, DexError::SlippageExceeded);

    let new_in = reserve_in
        .checked_add(amount_in)
        .ok_or(DexError::MathOverflow)?;
    let new_out = reserve_out
        .checked_sub(quote.amount_out)
        .ok_or(DexError::MathOverflow)?;
    // Defence in depth: the math already guarantees this.
    require!(
        new_in as u128 * new_out as u128 >= reserve_in as u128 * reserve_out as u128,
        DexError::InvariantViolated
    );
    (pool.reserve_a, pool.reserve_b) = if a_to_b {
        (new_in, new_out)
    } else {
        (new_out, new_in)
    };

    let accounts = &ctx.accounts;
    let (user_in, vault_in, vault_out, user_out) = if a_to_b {
        (
            &accounts.user_token_a,
            &accounts.vault_a,
            &accounts.vault_b,
            &accounts.user_token_b,
        )
    } else {
        (
            &accounts.user_token_b,
            &accounts.vault_b,
            &accounts.vault_a,
            &accounts.user_token_a,
        )
    };
    token::transfer(
        CpiContext::new(
            accounts.token_program.key(),
            Transfer {
                from: user_in.to_account_info(),
                to: vault_in.to_account_info(),
                authority: accounts.user.to_account_info(),
            },
        ),
        amount_in,
    )?;
    token::transfer(
        CpiContext::new_with_signer(
            accounts.token_program.key(),
            Transfer {
                from: vault_out.to_account_info(),
                to: user_out.to_account_info(),
                authority: accounts.pool.to_account_info(),
            },
            pool_signer_seeds!(accounts.pool),
        ),
        quote.amount_out,
    )?;

    emit_cpi!(Swapped {
        pool: ctx.accounts.pool.key(),
        user: ctx.accounts.user.key(),
        a_to_b,
        amount_in,
        amount_out: quote.amount_out,
        fee: quote.fee,
        reserve_a: ctx.accounts.pool.reserve_a,
        reserve_b: ctx.accounts.pool.reserve_b,
    });
    Ok(())
}
