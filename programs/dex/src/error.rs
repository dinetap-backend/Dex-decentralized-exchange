use anchor_lang::prelude::*;

#[error_code]
pub enum DexError {
    #[msg("Mints must be different and passed in ascending address order")]
    InvalidMintOrder,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("The transaction deadline has passed")]
    DeadlineExceeded,
    #[msg("Price moved past your slippage limit")]
    SlippageExceeded,
    #[msg("The pool has no liquidity")]
    EmptyPool,
    #[msg("The first deposit is too small")]
    InsufficientInitialLiquidity,
    #[msg("Amount is too small to produce any output")]
    OutputTooSmall,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Pool invariant violated")]
    InvariantViolated,
}
