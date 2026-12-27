//! Runs the compiled program inside LiteSVM. Build first: `anchor build`.

use anchor_lang::{
    prelude::{Clock, Pubkey},
    solana_program::{instruction::Instruction, program_pack::Pack, system_instruction},
    system_program, AccountDeserialize, InstructionData, ToAccountMetas,
};
use anchor_spl::token::{
    spl_token::{self, state::Account as SplAccount},
    ID as TOKEN_ID,
};
use dex::{constants::*, error::DexError, state::Pool};
use litesvm::LiteSVM;
use proptest::prelude::*;
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

const FAR: i64 = i64::MAX;
const UNIT: u64 = 1_000_000;

struct User {
    key: Keypair,
    a: Pubkey,
    b: Pubkey,
    lp: Pubkey,
}

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    mint_a: Pubkey,
    mint_b: Pubkey,
    pool: Pubkey,
    vault_a: Pubkey,
    vault_b: Pubkey,
    lp_mint: Pubkey,
    event_authority: Pubkey,
}

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &dex::ID).0
}

fn send(svm: &mut LiteSVM, ixs: &[Instruction], signers: &[&Keypair]) -> Result<(), String> {
    svm.expire_blockhash();
    let msg = Message::new_with_blockhash(ixs, Some(&signers[0].pubkey()), &svm.latest_blockhash());
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    svm.send_transaction(tx)
        .map(|_| ())
        .map_err(|e| format!("{:?} {}", e.err, e.meta.logs.join("\n")))
}

fn assert_dex_error(result: Result<(), String>, expected: DexError) {
    let err = result.expect_err("transaction should fail");
    let code = u32::from(expected);
    assert!(
        err.contains(&format!("Custom({code})")),
        "expected {code}, got {err}"
    );
}

fn create_mint(svm: &mut LiteSVM, admin: &Keypair) -> Pubkey {
    let mint = Keypair::new();
    let rent = svm.minimum_balance_for_rent_exemption(spl_token::state::Mint::LEN);
    let ixs = [
        system_instruction::create_account(
            &admin.pubkey(),
            &mint.pubkey(),
            rent,
            spl_token::state::Mint::LEN as u64,
            &TOKEN_ID,
        ),
        spl_token::instruction::initialize_mint2(
            &TOKEN_ID,
            &mint.pubkey(),
            &admin.pubkey(),
            None,
            6,
        )
        .unwrap(),
    ];
    send(svm, &ixs, &[admin, &mint]).unwrap();
    mint.pubkey()
}

fn create_token_account(
    svm: &mut LiteSVM,
    admin: &Keypair,
    mint: &Pubkey,
    owner: &Pubkey,
    amount: u64,
) -> Pubkey {
    let account = Keypair::new();
    let rent = svm.minimum_balance_for_rent_exemption(SplAccount::LEN);
    let mut ixs = vec![
        system_instruction::create_account(
            &admin.pubkey(),
            &account.pubkey(),
            rent,
            SplAccount::LEN as u64,
            &TOKEN_ID,
        ),
        spl_token::instruction::initialize_account3(&TOKEN_ID, &account.pubkey(), mint, owner)
            .unwrap(),
    ];
    if amount > 0 {
        ixs.push(
            spl_token::instruction::mint_to(
                &TOKEN_ID,
                mint,
                &account.pubkey(),
                &admin.pubkey(),
                &[],
                amount,
            )
            .unwrap(),
        );
    }
    send(svm, &ixs, &[admin, &account]).unwrap();
    account.pubkey()
}

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let so = concat!(env!("CARGO_MANIFEST_DIR"), "/../../target/deploy/dex.so");
        svm.add_program_from_file(dex::ID, so)
            .expect("run `anchor build` before the integration tests");
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 1_000_000_000_000).unwrap();
        let (m1, m2) = (create_mint(&mut svm, &admin), create_mint(&mut svm, &admin));
        let (mint_a, mint_b) = if m1 < m2 { (m1, m2) } else { (m2, m1) };
        let pool = pda(&[POOL_SEED, mint_a.as_ref(), mint_b.as_ref()]);
        Env {
            svm,
            admin,
            mint_a,
            mint_b,
            pool,
            vault_a: pda(&[VAULT_A_SEED, pool.as_ref()]),
            vault_b: pda(&[VAULT_B_SEED, pool.as_ref()]),
            lp_mint: pda(&[LP_MINT_SEED, pool.as_ref()]),
            event_authority: pda(&[b"__event_authority"]),
        }
    }

    fn with_pool() -> Self {
        let mut env = Self::new();
        env.initialize(env.mint_a, env.mint_b).unwrap();
        env
    }

    fn initialize(&mut self, mint_a: Pubkey, mint_b: Pubkey) -> Result<(), String> {
        let pool = pda(&[POOL_SEED, mint_a.as_ref(), mint_b.as_ref()]);
        let ix = Instruction::new_with_bytes(
            dex::ID,
            &dex::instruction::InitializePool {}.data(),
            dex::accounts::InitializePool {
                creator: self.admin.pubkey(),
                mint_a,
                mint_b,
                pool,
                vault_a: pda(&[VAULT_A_SEED, pool.as_ref()]),
                vault_b: pda(&[VAULT_B_SEED, pool.as_ref()]),
                lp_mint: pda(&[LP_MINT_SEED, pool.as_ref()]),
                token_program: TOKEN_ID,
                system_program: system_program::ID,
                event_authority: self.event_authority,
                program: dex::ID,
            }
            .to_account_metas(None),
        );
        send(&mut self.svm, &[ix], &[&self.admin])
    }

    fn user(&mut self, a: u64, b: u64) -> User {
        let key = Keypair::new();
        self.svm.airdrop(&key.pubkey(), 1_000_000_000).unwrap();
        let owner = key.pubkey();
        User {
            a: create_token_account(&mut self.svm, &self.admin, &self.mint_a, &owner, a),
            b: create_token_account(&mut self.svm, &self.admin, &self.mint_b, &owner, b),
            lp: create_token_account(&mut self.svm, &self.admin, &self.lp_mint, &owner, 0),
            key,
        }
    }

    fn add(&mut self, u: &User, a: u64, b: u64, min_lp: u64, deadline: i64) -> Result<(), String> {
        let ix = Instruction::new_with_bytes(
            dex::ID,
            &dex::instruction::AddLiquidity {
                max_a: a,
                max_b: b,
                min_lp,
                deadline,
            }
            .data(),
            dex::accounts::AddLiquidity {
                user: u.key.pubkey(),
                pool: self.pool,
                vault_a: self.vault_a,
                vault_b: self.vault_b,
                lp_mint: self.lp_mint,
                user_token_a: u.a,
                user_token_b: u.b,
                user_lp: u.lp,
                token_program: TOKEN_ID,
                event_authority: self.event_authority,
                program: dex::ID,
            }
            .to_account_metas(None),
        );
        send(&mut self.svm, &[ix], &[&u.key])
    }

    fn remove(&mut self, u: &User, lp: u64, min_a: u64, min_b: u64) -> Result<(), String> {
        let ix = Instruction::new_with_bytes(
            dex::ID,
            &dex::instruction::RemoveLiquidity {
                lp_amount: lp,
                min_a,
                min_b,
                deadline: FAR,
            }
            .data(),
            dex::accounts::RemoveLiquidity {
                user: u.key.pubkey(),
                pool: self.pool,
                vault_a: self.vault_a,
                vault_b: self.vault_b,
                lp_mint: self.lp_mint,
                user_token_a: u.a,
                user_token_b: u.b,
                user_lp: u.lp,
                token_program: TOKEN_ID,
                event_authority: self.event_authority,
                program: dex::ID,
            }
            .to_account_metas(None),
        );
        send(&mut self.svm, &[ix], &[&u.key])
    }

    fn swap_accounts(&self, u: &User) -> dex::accounts::Swap {
        dex::accounts::Swap {
            user: u.key.pubkey(),
            pool: self.pool,
            vault_a: self.vault_a,
            vault_b: self.vault_b,
            user_token_a: u.a,
            user_token_b: u.b,
            token_program: TOKEN_ID,
            event_authority: self.event_authority,
            program: dex::ID,
        }
    }

    fn swap_with(
        &mut self,
        u: &User,
        accounts: dex::accounts::Swap,
        amount_in: u64,
        min_amount_out: u64,
        a_to_b: bool,
        deadline: i64,
    ) -> Result<(), String> {
        let ix = Instruction::new_with_bytes(
            dex::ID,
            &dex::instruction::Swap {
                amount_in,
                min_amount_out,
                a_to_b,
                deadline,
            }
            .data(),
            accounts.to_account_metas(None),
        );
        send(&mut self.svm, &[ix], &[&u.key])
    }

    fn swap(&mut self, u: &User, amount: u64, min: u64, a_to_b: bool) -> Result<(), String> {
        self.swap_with(u, self.swap_accounts(u), amount, min, a_to_b, FAR)
    }

    fn balance(&self, account: &Pubkey) -> u64 {
        SplAccount::unpack(&self.svm.get_account(account).unwrap().data)
            .unwrap()
            .amount
    }

    fn state(&self) -> Pool {
        let account = self.svm.get_account(&self.pool).unwrap();
        Pool::try_deserialize(&mut account.data.as_slice()).unwrap()
    }

    fn lp_mint_supply(&self) -> u64 {
        let account = self.svm.get_account(&self.lp_mint).unwrap();
        spl_token::state::Mint::unpack(&account.data)
            .unwrap()
            .supply
    }

    /// Accounting that must hold after every instruction.
    fn check_solvent(&self) {
        let p = self.state();
        assert!(self.balance(&self.vault_a) >= p.reserve_a);
        assert!(self.balance(&self.vault_b) >= p.reserve_b);
        if p.lp_supply > 0 {
            assert!(self.lp_mint_supply() + MINIMUM_LIQUIDITY <= p.lp_supply);
        }
    }
}

#[test]
fn full_lifecycle() {
    let mut env = Env::with_pool();
    let lp = env.user(1_000 * UNIT, 4_000 * UNIT);
    env.add(&lp, 1_000 * UNIT, 4_000 * UNIT, 0, FAR).unwrap();
    assert_eq!(env.balance(&lp.lp), 2_000 * UNIT - MINIMUM_LIQUIDITY);
    assert_eq!(env.state().fee_bps, FEE_BPS);

    let trader = env.user(10 * UNIT, 0);
    let expected = dex::math::quote_swap(10 * UNIT, 1_000 * UNIT, 4_000 * UNIT, FEE_BPS).unwrap();
    env.swap(&trader, 10 * UNIT, expected.amount_out, true)
        .unwrap();
    assert_eq!(env.balance(&trader.a), 0);
    assert_eq!(env.balance(&trader.b), expected.amount_out);

    env.swap(&trader, expected.amount_out, 0, false).unwrap();
    assert!(
        env.balance(&trader.a) < 10 * UNIT,
        "a round trip must cost fees"
    );
    assert_eq!(env.balance(&trader.b), 0);

    let shares = env.balance(&lp.lp);
    env.remove(&lp, shares, 0, 0).unwrap();
    assert!(
        env.balance(&lp.a) > 1_000 * UNIT - UNIT / 100,
        "fees belong to the provider"
    );
    let p = env.state();
    assert_eq!(p.lp_supply, MINIMUM_LIQUIDITY);
    assert!(p.reserve_a > 0 && p.reserve_b > 0);
    env.check_solvent();
}

#[test]
fn rejects_bad_mint_order_and_duplicates() {
    let mut env = Env::new();
    let (a, b) = (env.mint_a, env.mint_b);
    assert_dex_error(env.initialize(b, a), DexError::InvalidMintOrder);
    assert_dex_error(env.initialize(a, a), DexError::InvalidMintOrder);
    env.initialize(a, b).unwrap();
    assert!(env.initialize(a, b).is_err());
}

#[test]
fn enforces_slippage_deadline_and_amounts() {
    let mut env = Env::with_pool();
    let u = env.user(2_000 * UNIT, 2_000 * UNIT);
    assert_dex_error(env.swap(&u, UNIT, 0, true), DexError::EmptyPool);
    assert_dex_error(
        env.add(&u, 1_000, 1_000, 0, FAR),
        DexError::InsufficientInitialLiquidity,
    );
    env.add(&u, 1_000 * UNIT, 1_000 * UNIT, 0, FAR).unwrap();

    let out = dex::math::quote_swap(UNIT, 1_000 * UNIT, 1_000 * UNIT, FEE_BPS)
        .unwrap()
        .amount_out;
    assert_dex_error(
        env.swap(&u, UNIT, out + 1, true),
        DexError::SlippageExceeded,
    );
    assert_dex_error(env.swap(&u, 0, 0, true), DexError::ZeroAmount);
    assert_dex_error(env.swap(&u, 1, 0, true), DexError::OutputTooSmall);
    assert_dex_error(
        env.add(&u, UNIT, UNIT, UNIT + 1, FAR),
        DexError::SlippageExceeded,
    );
    assert_dex_error(
        env.remove(&u, UNIT, UNIT + 1, 0),
        DexError::SlippageExceeded,
    );
    assert_dex_error(env.remove(&u, 0, 0, 0), DexError::ZeroAmount);

    let mut clock: Clock = env.svm.get_sysvar();
    clock.unix_timestamp = 1_000;
    env.svm.set_sysvar(&clock);
    let accounts = env.swap_accounts(&u);
    assert_dex_error(
        env.swap_with(&u, accounts, UNIT, 0, true, 999),
        DexError::DeadlineExceeded,
    );
    assert_dex_error(env.add(&u, UNIT, UNIT, 0, 999), DexError::DeadlineExceeded);
}

#[test]
fn rejects_substituted_accounts() {
    let mut env = Env::with_pool();
    let victim = env.user(1_000 * UNIT, 1_000 * UNIT);
    env.add(&victim, 500 * UNIT, 500 * UNIT, 0, FAR).unwrap();
    let thief = env.user(100 * UNIT, 100 * UNIT);

    // Attacker-owned vaults
    let mut accounts = env.swap_accounts(&thief);
    accounts.vault_a = thief.a;
    assert!(env.swap_with(&thief, accounts, UNIT, 0, true, FAR).is_err());

    // Someone else's token account as the funding source
    let mut accounts = env.swap_accounts(&thief);
    accounts.user_token_a = victim.a;
    assert!(env.swap_with(&thief, accounts, UNIT, 0, true, FAR).is_err());

    // Swapped mint sides
    let mut accounts = env.swap_accounts(&thief);
    (accounts.user_token_a, accounts.user_token_b) = (thief.b, thief.a);
    assert!(env.swap_with(&thief, accounts, UNIT, 0, true, FAR).is_err());

    // Fake token program
    let mut accounts = env.swap_accounts(&thief);
    accounts.token_program = system_program::ID;
    assert!(env.swap_with(&thief, accounts, UNIT, 0, true, FAR).is_err());

    // Burning LP tokens the caller doesn't own
    let stolen = User {
        key: thief.key.insecure_clone(),
        a: thief.a,
        b: thief.b,
        lp: victim.lp,
    };
    assert!(env.remove(&stolen, UNIT, 0, 0).is_err());
    env.check_solvent();
}

#[test]
fn donations_do_not_move_the_price() {
    let mut env = Env::with_pool();
    let u = env.user(1_000 * UNIT, 1_000 * UNIT);
    env.add(&u, 100 * UNIT, 100 * UNIT, 0, FAR).unwrap();
    let before = env.state();
    let ix = spl_token::instruction::transfer(
        &TOKEN_ID,
        &u.a,
        &env.vault_a,
        &u.key.pubkey(),
        &[],
        500 * UNIT,
    )
    .unwrap();
    send(&mut env.svm, &[ix], &[&u.key]).unwrap();
    let after = env.state();
    assert_eq!(
        (before.reserve_a, before.reserve_b),
        (after.reserve_a, after.reserve_b)
    );

    // A later depositor still gets a fair share.
    let next = env.user(100 * UNIT, 100 * UNIT);
    env.add(&next, 100 * UNIT, 100 * UNIT, 100 * UNIT, FAR)
        .unwrap();
    env.check_solvent();
}

/// Random instruction sequences: the value behind each LP unit never falls and
/// the vaults always cover the reserves.
fn check_sequence(ops: Vec<(u8, u64)>) -> Result<(), TestCaseError> {
    let mut env = Env::with_pool();
    let u = env.user(1_000_000 * UNIT, 1_000_000 * UNIT);
    env.add(&u, 100 * UNIT, 250 * UNIT, 0, FAR).unwrap();

    for (op, amount) in ops {
        let before = env.state();
        // Rejected instructions are fine here; they must simply leave state intact.
        let _ = match op {
            0 => env.swap(&u, amount, 0, true),
            1 => env.swap(&u, amount, 0, false),
            2 => env.add(&u, amount, amount, 0, FAR),
            _ => {
                let held = env.balance(&u.lp);
                env.remove(&u, amount.min(held), 0, 0)
            }
        };
        let after = env.state();
        let k = |p: &Pool| p.reserve_a as u128 * p.reserve_b as u128;
        if before.lp_supply == after.lp_supply {
            prop_assert!(k(&after) >= k(&before));
        } else {
            // Exact per-side bounds are covered in math.rs; this checks sqrt(k) per LP unit.
            let value = |p: &Pool| (k(p) as f64).sqrt() / p.lp_supply as f64;
            prop_assert!(value(&after) >= value(&before) * (1.0 - 1e-12));
        }
        env.check_solvent();
    }
    Ok(())
}

/// Each block runs on its own thread, so the cases finish sooner.
macro_rules! sequence_tests {
    ($($name:ident),*) => {
        proptest! {
            #![proptest_config(ProptestConfig { cases: 8, failure_persistence: None, ..ProptestConfig::default() })]
            $(
                #[test]
                fn $name(ops in prop::collection::vec((0u8..4, 1u64..200_000_000), 1..25)) {
                    check_sequence(ops)?;
                }
            )*
        }
    };
}
sequence_tests!(random_sequences_1, random_sequences_2, random_sequences_3);
