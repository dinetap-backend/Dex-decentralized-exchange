use anchor_lang::prelude::*;
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::{constants::*, error::DexError, events::PoolInitialized, state::Pool};

#[event_cpi]
#[derive(Accounts)]
pub struct InitializePool<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    // Ascending order makes the pool address unique per pair.
    #[account(constraint = mint_a.key() < mint_b.key() @ DexError::InvalidMintOrder)]
    pub mint_a: Box<Account<'info, Mint>>,
    pub mint_b: Box<Account<'info, Mint>>,
    #[account(
        init,
        payer = creator,
        space = 8 + Pool::INIT_SPACE,
        seeds = [POOL_SEED, mint_a.key().as_ref(), mint_b.key().as_ref()],
        bump
    )]
    pub pool: Box<Account<'info, Pool>>,
    #[account(
        init,
        payer = creator,
        seeds = [VAULT_A_SEED, pool.key().as_ref()],
        bump,
        token::mint = mint_a,
        token::authority = pool
    )]
    pub vault_a: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = creator,
        seeds = [VAULT_B_SEED, pool.key().as_ref()],
        bump,
        token::mint = mint_b,
        token::authority = pool
    )]
    pub vault_b: Box<Account<'info, TokenAccount>>,
    #[account(
        init,
        payer = creator,
        seeds = [LP_MINT_SEED, pool.key().as_ref()],
        bump,
        mint::decimals = LP_DECIMALS,
        mint::authority = pool
    )]
    pub lp_mint: Box<Account<'info, Mint>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn handle_initialize_pool(mut ctx: Context<InitializePool>) -> Result<()> {
    let bump = ctx.bumps.pool;
    let a = &mut ctx.accounts;
    a.pool.set_inner(Pool {
        mint_a: a.mint_a.key(),
        mint_b: a.mint_b.key(),
        vault_a: a.vault_a.key(),
        vault_b: a.vault_b.key(),
        lp_mint: a.lp_mint.key(),
        reserve_a: 0,
        reserve_b: 0,
        lp_supply: 0,
        fee_bps: FEE_BPS,
        bump,
    });

    emit_cpi!(PoolInitialized {
        pool: ctx.accounts.pool.key(),
        mint_a: ctx.accounts.mint_a.key(),
        mint_b: ctx.accounts.mint_b.key(),
        lp_mint: ctx.accounts.lp_mint.key(),
        creator: ctx.accounts.creator.key(),
    });
    Ok(())
}
