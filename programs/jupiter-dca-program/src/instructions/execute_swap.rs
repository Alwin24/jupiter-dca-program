use anchor_lang::{
    prelude::*,
    solana_program::{instruction::Instruction, program::invoke_signed},
};
use anchor_spl::token::{Mint, Token, TokenAccount};

use crate::{
    error::DcaError,
    events::CycleExecuted,
    jupiter::{program::Jupiter, types::RoutePlanStepV2},
    state::Position,
    POSITION_SEED,
};

#[derive(AnchorDeserialize, AnchorSerialize, Clone)]
pub struct SwapArgs {
    in_amount: u64,
    qouted_out_amount: u64,
    slippage_bps: u16,
    platform_fee_bps: u16,
    positive_slippage_bps: u16,
    route_plan: Vec<RoutePlanStepV2>,
}

#[derive(Accounts)]
pub struct ExecuteSwap<'info> {
    pub keeper: Signer<'info>,

    #[account(
        mut,
        has_one = input_mint,
        has_one = output_mint,
    )]
    pub position: Account<'info, Position>,
    pub input_mint: Account<'info, Mint>,
    pub output_mint: Account<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = input_mint,
        associated_token::authority = position,
    )]
    pub input_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        associated_token::mint = output_mint,
        associated_token::authority = position,
    )]
    pub output_vault: Account<'info, TokenAccount>,

    pub jupiter_program: Program<'info, Jupiter>,
    pub token_program: Program<'info, Token>,
    // remaining_accounts: Jupiter's full route account list
}

pub fn execute_swap_handler<'info>(
    ctx: Context<'_, '_, 'info, 'info, ExecuteSwap<'info>>,
    jupiter_data: Vec<u8>,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    {
        let position = &ctx.accounts.position;
        require!(position.cycles_remaining > 0, DcaError::PositionComplete);
        let next = position
            .last_execution_ts
            .checked_add(position.interval_seconds as i64)
            .ok_or(DcaError::MathOverflow)?;
        require!(now >= next, DcaError::TooEarly);
        require!(
            ctx.accounts.input_vault.amount >= position.amount_per_cycle,
            DcaError::InsufficientVaultBalance
        );
    }

    let pre_in = ctx.accounts.input_vault.amount;
    let pre_out = ctx.accounts.output_vault.amount;

    // check the args passed to jupiter if required
    let _jupiter_swap_args = SwapArgs::try_from_slice(&jupiter_data[8..])?;

    let owner_key = ctx.accounts.position.owner;
    let nonce_bytes = ctx.accounts.position.nonce.to_le_bytes();
    let bump_arr = [ctx.accounts.position.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        POSITION_SEED,
        owner_key.as_ref(),
        nonce_bytes.as_ref(),
        &bump_arr,
    ]];

    swap_on_jupiter(
        ctx.remaining_accounts,
        ctx.accounts.jupiter_program.to_account_info(),
        &jupiter_data,
        &ctx.accounts.position.key(),
        signer_seeds,
    )?;

    ctx.accounts.input_vault.reload()?;
    ctx.accounts.output_vault.reload()?;

    let actual_in = pre_in
        .checked_sub(ctx.accounts.input_vault.amount)
        .ok_or(DcaError::MathOverflow)?;
    let actual_out = ctx
        .accounts
        .output_vault
        .amount
        .checked_sub(pre_out)
        .ok_or(DcaError::MathOverflow)?;

    let position = &mut ctx.accounts.position;
    require!(
        actual_in == position.amount_per_cycle,
        DcaError::UnexpectedInputDelta
    );

    require!(
        actual_out >= position.min_out_per_cycle,
        DcaError::SlippageExceeded
    );

    let cycle_index = position.cycles_remaining;
    position.cycles_remaining -= 1;
    position.last_execution_ts = now;

    emit!(CycleExecuted {
        position: position.key(),
        cycle_index,
        in_spent: actual_in,
        out_received: actual_out,
        executed_at: now,
    });

    Ok(())
}

/// jupiter CPI helper, set is_signer to true for the PDA
pub fn swap_on_jupiter<'info>(
    remaining_accounts: &[AccountInfo<'info>],
    jupiter_program: AccountInfo<'info>,
    data: &[u8],
    pda_signer: &Pubkey,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    let accounts: Vec<AccountMeta> = remaining_accounts
        .iter()
        .map(|acc| AccountMeta {
            pubkey: *acc.key,
            is_signer: acc.key == pda_signer,
            is_writable: acc.is_writable,
        })
        .collect();

    let account_infos: Vec<AccountInfo> = remaining_accounts.to_vec();

    invoke_signed(
        &Instruction {
            program_id: *jupiter_program.key,
            accounts,
            data: data.to_vec(),
        },
        &account_infos,
        signer_seeds,
    )
    .map_err(Into::into)
}
