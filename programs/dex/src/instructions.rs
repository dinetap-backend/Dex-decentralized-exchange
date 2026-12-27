pub mod add_liquidity;
pub mod initialize_pool;
pub mod remove_liquidity;
pub mod swap;

pub use add_liquidity::*;
pub use initialize_pool::*;
pub use remove_liquidity::*;
pub use swap::*;

use crate::error::DexError;
use anchor_lang::prelude::*;

pub(crate) fn check_deadline(deadline: i64) -> Result<()> {
    require!(
        Clock::get()?.unix_timestamp <= deadline,
        DexError::DeadlineExceeded
    );
    Ok(())
}
