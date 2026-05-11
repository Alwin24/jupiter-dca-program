use anchor_lang::prelude::*;

#[event]
pub struct DcaCreated {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub input_mint: Pubkey,
    pub output_mint: Pubkey,
    pub amount_per_cycle: u64,
    pub min_out_per_cycle: u64,
    pub total_cycles: u64,
    pub interval_seconds: u64,
}

#[event]
pub struct CycleExecuted {
    pub position: Pubkey,
    pub cycle_index: u64,
    pub in_spent: u64,
    pub out_received: u64,
    pub executed_at: i64,
}

#[event]
pub struct OutputClaimed {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub amount: u64,
}

#[event]
pub struct DcaClosed {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub input_returned: u64,
    pub output_returned: u64,
}
