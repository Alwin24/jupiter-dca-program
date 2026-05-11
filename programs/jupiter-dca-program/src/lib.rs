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

#[program]
pub mod jupiter_dca_program {
    use super::*;
}
