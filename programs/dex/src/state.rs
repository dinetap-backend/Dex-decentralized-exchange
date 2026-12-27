use anchor_lang::prelude::*;

/// One pool per mint pair. The pool PDA owns both vaults and is the LP mint authority.
#[account]
#[derive(InitSpace, Debug)]
pub struct Pool {
    pub mint_a: Pubkey,
    pub mint_b: Pubkey,
    pub vault_a: Pubkey,
    pub vault_b: Pubkey,
    pub lp_mint: Pubkey,
    /// Tracked separately from vault balances, so tokens sent straight to a
    /// vault cannot move the price.
    pub reserve_a: u64,
    pub reserve_b: u64,
    /// Outstanding LP units including the permanently locked `MINIMUM_LIQUIDITY`.
    pub lp_supply: u64,
    pub fee_bps: u16,
    pub bump: u8,
}

#[macro_export]
macro_rules! pool_signer_seeds {
    ($pool:expr) => {
        &[&[
            $crate::constants::POOL_SEED,
            $pool.mint_a.as_ref(),
            $pool.mint_b.as_ref(),
            &[$pool.bump],
        ]]
    };
}
