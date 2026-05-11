use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Position {
    /// User who owns this DCA strategy. Only this key can claim_output or close_dca.
    pub owner: Pubkey,

    /// SPL mint of the token being spent.
    pub input_mint: Pubkey,

    /// SPL mint of the token being accumulated.
    pub output_mint: Pubkey,

    /// Input-token units spent per execute_swap. Fixed at create.
    pub amount_per_cycle: u64,

    /// Catastrophic-loss floor: every execute_swap must yield at least this much output.
    pub min_out_per_cycle: u64,

    /// Minimum seconds between successful executions.
    pub interval_seconds: u64,

    /// Decrements on each successful execute_swap. Position is exhausted at 0.
    pub cycles_remaining: u64,

    /// Unix seconds of the most recent execute_swap (or create_dca, for the first cycle).
    pub last_execution_ts: i64,

    /// Client-chosen salt that gives this Position its PDA address.
    pub nonce: u64,

    /// Cached bump for the Position PDA — saves CU on invoke_signed.
    pub bump: u8,

    /// Reserved for future fields (Pyth feed, paused flag, keeper fee bps, ...).
    pub _reserved: [u8; 64],
}
