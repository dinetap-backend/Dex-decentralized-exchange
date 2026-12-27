use anchor_lang::prelude::*;

#[constant]
pub const POOL_SEED: &[u8] = b"pool";
#[constant]
pub const VAULT_A_SEED: &[u8] = b"vault_a";
#[constant]
pub const VAULT_B_SEED: &[u8] = b"vault_b";
#[constant]
pub const LP_MINT_SEED: &[u8] = b"lp_mint";

/// Swap fee in basis points. All of it stays in the pool for liquidity providers.
#[constant]
pub const FEE_BPS: u16 = 30;
#[constant]
pub const BPS_DENOMINATOR: u16 = 10_000;

/// LP units counted in `Pool::lp_supply` on the first deposit but never minted.
/// They can never be redeemed, so a pool can't be emptied and its share price
/// can't be inflated cheaply by the first depositor.
#[constant]
pub const MINIMUM_LIQUIDITY: u64 = 1_000;

pub const LP_DECIMALS: u8 = 6;
