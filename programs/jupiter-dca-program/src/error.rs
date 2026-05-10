use anchor_lang::prelude::*;

#[error_code]
pub enum DcaError {
    #[msg("amount_per_cycle must be > 0")]
    InvalidAmountPerCycle,
    #[msg("interval_seconds must be > 0")]
    InvalidInterval,
    #[msg("total_cycles must be > 0")]
    InvalidTotalCycles,
    #[msg("input_mint and output_mint must differ")]
    SameInputOutputMint,
    #[msg("Math overflow")]
    MathOverflow,
    #[msg("Position has no remaining cycles")]
    PositionComplete,
    #[msg("Too early: interval has not elapsed")]
    TooEarly,
    #[msg("Input vault has insufficient balance for a cycle")]
    InsufficientVaultBalance,
    #[msg("Jupiter swap consumed an unexpected input amount")]
    UnexpectedInputDelta,
    #[msg("Output received below slippage floor")]
    SlippageExceeded,
}
