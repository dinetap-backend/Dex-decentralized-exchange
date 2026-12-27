//! Pure AMM arithmetic. Every rounding decision favours the pool.

use crate::{
    constants::{BPS_DENOMINATOR, MINIMUM_LIQUIDITY},
    error::DexError,
};

type MathResult<T> = core::result::Result<T, DexError>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SwapQuote {
    pub amount_out: u64,
    pub fee: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DepositQuote {
    pub amount_a: u64,
    pub amount_b: u64,
    /// LP units sent to the depositor.
    pub lp_minted: u64,
    /// Pool LP supply after the deposit.
    pub lp_supply: u64,
}

fn to_u64(v: u128) -> MathResult<u64> {
    u64::try_from(v).map_err(|_| DexError::MathOverflow)
}

/// floor(a * b / d). The product of two u64 values always fits in u128.
fn mul_div_floor(a: u64, b: u64, d: u64) -> MathResult<u64> {
    if d == 0 {
        return Err(DexError::EmptyPool);
    }
    to_u64(a as u128 * b as u128 / d as u128)
}

/// ceil(a * b / d)
fn mul_div_ceil(a: u64, b: u64, d: u64) -> MathResult<u64> {
    if d == 0 {
        return Err(DexError::EmptyPool);
    }
    to_u64((a as u128 * b as u128).div_ceil(d as u128))
}

pub fn quote_swap(
    amount_in: u64,
    reserve_in: u64,
    reserve_out: u64,
    fee_bps: u16,
) -> MathResult<SwapQuote> {
    if amount_in == 0 {
        return Err(DexError::ZeroAmount);
    }
    if reserve_in == 0 || reserve_out == 0 {
        return Err(DexError::EmptyPool);
    }
    let fee = mul_div_ceil(amount_in, fee_bps as u64, BPS_DENOMINATOR as u64)?;
    let net_in = amount_in.checked_sub(fee).ok_or(DexError::MathOverflow)? as u128;
    let amount_out = to_u64(reserve_out as u128 * net_in / (reserve_in as u128 + net_in))?;
    if amount_out == 0 {
        return Err(DexError::OutputTooSmall);
    }
    Ok(SwapQuote { amount_out, fee })
}

/// Largest deposit at the current pool ratio that fits within both maximums.
pub fn quote_deposit(
    max_a: u64,
    max_b: u64,
    reserve_a: u64,
    reserve_b: u64,
    lp_supply: u64,
) -> MathResult<DepositQuote> {
    if max_a == 0 || max_b == 0 {
        return Err(DexError::ZeroAmount);
    }

    if lp_supply == 0 {
        let lp_supply = to_u64((max_a as u128 * max_b as u128).isqrt())?;
        if lp_supply <= MINIMUM_LIQUIDITY {
            return Err(DexError::InsufficientInitialLiquidity);
        }
        return Ok(DepositQuote {
            amount_a: max_a,
            amount_b: max_b,
            lp_minted: lp_supply - MINIMUM_LIQUIDITY,
            lp_supply,
        });
    }

    // If B is the scarce side the needed amount may not even fit in u64.
    let (amount_a, amount_b) = match mul_div_ceil(max_a, reserve_b, reserve_a) {
        Ok(b) if b <= max_b => (max_a, b),
        Ok(_) | Err(DexError::MathOverflow) => (mul_div_ceil(max_b, reserve_a, reserve_b)?, max_b),
        Err(e) => return Err(e),
    };
    if amount_a > max_a {
        return Err(DexError::InvariantViolated);
    }

    let lp_minted = mul_div_floor(amount_a, lp_supply, reserve_a)?
        .min(mul_div_floor(amount_b, lp_supply, reserve_b)?);
    if lp_minted == 0 {
        return Err(DexError::OutputTooSmall);
    }
    Ok(DepositQuote {
        amount_a,
        amount_b,
        lp_minted,
        lp_supply: lp_supply
            .checked_add(lp_minted)
            .ok_or(DexError::MathOverflow)?,
    })
}

/// Tokens returned for burning `lp_amount`.
pub fn quote_withdraw(
    lp_amount: u64,
    reserve_a: u64,
    reserve_b: u64,
    lp_supply: u64,
) -> MathResult<(u64, u64)> {
    if lp_amount == 0 {
        return Err(DexError::ZeroAmount);
    }
    let a = mul_div_floor(lp_amount, reserve_a, lp_supply)?;
    let b = mul_div_floor(lp_amount, reserve_b, lp_supply)?;
    if a == 0 || b == 0 {
        return Err(DexError::OutputTooSmall);
    }
    Ok((a, b))
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn known_swap() {
        // fee = 30, net = 9_970, out = 1_000_000 * 9_970 / 1_009_970
        let q = quote_swap(10_000, 1_000_000, 1_000_000, 30).unwrap();
        assert_eq!(
            q,
            SwapQuote {
                amount_out: 9_871,
                fee: 30
            }
        );
    }

    #[test]
    fn first_deposit_locks_minimum() {
        let q = quote_deposit(4_000_000, 1_000_000, 0, 0, 0).unwrap();
        assert_eq!(q.lp_supply, 2_000_000);
        assert_eq!(q.lp_minted, 2_000_000 - MINIMUM_LIQUIDITY);
        assert!(matches!(
            quote_deposit(1_000, 1_000, 0, 0, 0),
            Err(DexError::InsufficientInitialLiquidity)
        ));
    }

    #[test]
    fn rejects_degenerate_input() {
        assert!(matches!(quote_swap(0, 1, 1, 30), Err(DexError::ZeroAmount)));
        assert!(matches!(quote_swap(1, 0, 1, 30), Err(DexError::EmptyPool)));
        assert!(matches!(
            quote_swap(1, 100, 100, 30),
            Err(DexError::OutputTooSmall)
        ));
        assert!(matches!(
            quote_withdraw(0, 1, 1, 1),
            Err(DexError::ZeroAmount)
        ));
    }

    #[test]
    fn handles_u64_extremes() {
        let q = quote_swap(u64::MAX, u64::MAX, u64::MAX, 30).unwrap();
        assert!(q.amount_out < u64::MAX / 2);
        assert!(quote_deposit(u64::MAX, u64::MAX, 0, 0, 0).is_ok());
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(20_000))]

        #[test]
        fn swap_never_decreases_k(
            amount in 1u64.., ra in 1u64.., rb in 1u64.., fee in 0u16..=1_000,
        ) {
            if let Ok(q) = quote_swap(amount, ra, rb, fee) {
                prop_assert!(q.amount_out < rb);
                let before = ra as u128 * rb as u128;
                // Skip pools whose new reserve would not fit; the program rejects them.
                if let Some(new_in) = ra.checked_add(amount) {
                    prop_assert!(new_in as u128 * (rb - q.amount_out) as u128 >= before);
                }
            }
        }

        #[test]
        fn swap_round_trip_never_profits(
            amount in 1u64..1 << 60, ra in 1u64..1 << 60, rb in 1u64..1 << 60,
        ) {
            if let Ok(q) = quote_swap(amount, ra, rb, 30) {
                if let Ok(back) = quote_swap(q.amount_out, rb - q.amount_out, ra + amount, 30) {
                    prop_assert!(back.amount_out <= amount);
                }
            }
        }

        #[test]
        fn deposit_respects_maximums_and_never_dilutes(
            ma in 1u64.., mb in 1u64.., ra in 1u64..1 << 62, rb in 1u64..1 << 62,
            s in 1u64..1 << 62,
        ) {
            // Real pools always satisfy supply <= sqrt(k).
            let supply = s.min((ra as u128 * rb as u128).isqrt() as u64);
            if let Ok(q) = quote_deposit(ma, mb, ra, rb, supply) {
                prop_assert!(q.amount_a <= ma && q.amount_b <= mb);
                let new_supply = q.lp_supply as u128;
                // reserve per LP unit must not fall on either side
                prop_assert!((ra as u128 + q.amount_a as u128) * supply as u128 >= ra as u128 * new_supply);
                prop_assert!((rb as u128 + q.amount_b as u128) * supply as u128 >= rb as u128 * new_supply);
            }
        }

        #[test]
        fn deposit_then_withdraw_never_profits(
            ma in 1u64..1 << 60, mb in 1u64..1 << 60, ra in 1u64..1 << 60, rb in 1u64..1 << 60,
        ) {
            let supply = (ra as u128 * rb as u128).isqrt() as u64;
            if let Ok(d) = quote_deposit(ma, mb, ra, rb, supply) {
                if let Ok((a, b)) = quote_withdraw(d.lp_minted, ra + d.amount_a, rb + d.amount_b, d.lp_supply) {
                    prop_assert!(a <= d.amount_a && b <= d.amount_b);
                }
            }
        }
    }
}
