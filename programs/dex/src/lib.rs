//! Constant-product (`x * y = k`) AMM for classic SPL tokens.
//!
//! Pools are permissionless and have no admin: nobody can pause a pool, change
//! its fee or withdraw its reserves.

pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod math;
pub mod state;

use anchor_lang::prelude::*;

pub use instructions::*;

declare_id!("Cbm9ZSg8WQfojHP3yhuv2DVCNFDav1WNN7gKJzfknfW4");

#[program]
pub mod dex {
    use super::*;

    /// Creates the empty pool for a mint pair.
    pub fn initialize_pool(ctx: Context<InitializePool>) -> Result<()> {
        initialize_pool::handle_initialize_pool(ctx)
    }

    /// Deposits both tokens at the pool ratio and mints LP tokens.
    pub fn add_liquidity(
        ctx: Context<AddLiquidity>,
        max_a: u64,
        max_b: u64,
        min_lp: u64,
        deadline: i64,
    ) -> Result<()> {
        add_liquidity::handle_add_liquidity(ctx, max_a, max_b, min_lp, deadline)
    }

    /// Burns LP tokens and returns the matching share of both reserves.
    pub fn remove_liquidity(
        ctx: Context<RemoveLiquidity>,
        lp_amount: u64,
        min_a: u64,
        min_b: u64,
        deadline: i64,
    ) -> Result<()> {
        remove_liquidity::handle_remove_liquidity(ctx, lp_amount, min_a, min_b, deadline)
    }

    /// Swaps an exact input amount for at least `min_amount_out`.
    pub fn swap(
        ctx: Context<Swap>,
        amount_in: u64,
        min_amount_out: u64,
        a_to_b: bool,
        deadline: i64,
    ) -> Result<()> {
        swap::handle_swap(ctx, amount_in, min_amount_out, a_to_b, deadline)
    }
}
