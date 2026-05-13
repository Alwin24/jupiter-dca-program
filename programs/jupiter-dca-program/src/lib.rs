use anchor_lang::prelude::*;

pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;

pub use constants::*;
pub use error::*;
pub use events::*;
pub use instructions::*;
pub use state::*;

declare_id!("BJtVmmKQq1fcgbyWtU1PBbyftNdKXpz4gnCaMFpVyuBz");
declare_program!(jupiter);

#[program]
pub mod jupiter_dca_program {
    use super::*;

    pub fn create_dca(
        ctx: Context<CreateDca>,
        nonce: u64,
        amount_per_cycle: u64,
        min_out_per_cycle: u64,
        interval_seconds: u64,
        total_cycles: u64,
    ) -> Result<()> {
        create_dca_handler(
            ctx,
            nonce,
            amount_per_cycle,
            min_out_per_cycle,
            interval_seconds,
            total_cycles,
        )
    }

    pub fn execute_swap<'info>(
        ctx: Context<'_, '_, 'info, 'info, ExecuteSwap<'info>>,
        jupiter_data: Vec<u8>,
    ) -> Result<()> {
        execute_swap_handler(ctx, jupiter_data)
    }

    pub fn claim_output(ctx: Context<ClaimOutput>) -> Result<()> {
        claim_output_handler(ctx)
    }

    pub fn close_dca(ctx: Context<CloseDca>) -> Result<()> {
        close_dca_handler(ctx)
    }
}
