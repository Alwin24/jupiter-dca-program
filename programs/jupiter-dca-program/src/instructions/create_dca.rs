use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};

use crate::{constants::POSITION_SEED, error::DcaError, events::DcaCreated, state::Position};

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateDca<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        init,
        payer = owner,
        space = 8 + Position::INIT_SPACE,
        seeds = [POSITION_SEED, owner.key().as_ref(), nonce.to_le_bytes().as_ref()],
        bump,
    )]
    pub position: Account<'info, Position>,

    pub input_mint: Account<'info, Mint>,

    #[account(
        constraint = output_mint.key() != input_mint.key()
        @DcaError::SameInputOutputMint
    )]
    pub output_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = owner,
        associated_token::mint = input_mint,
        associated_token::authority = position,
    )]
    pub input_vault: Account<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = owner,
        associated_token::mint = output_mint,
        associated_token::authority = position,
    )]
    pub output_vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        associated_token::mint = input_mint,
        associated_token::authority = owner,
    )]
    pub owner_input_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn create_dca_handler(
    ctx: Context<CreateDca>,
    nonce: u64,
    amount_per_cycle: u64,
    min_out_per_cycle: u64,
    interval_seconds: u64,
    total_cycles: u64,
) -> Result<()> {
    require!(amount_per_cycle > 0, DcaError::InvalidAmountPerCycle);
    require!(interval_seconds > 0, DcaError::InvalidInterval);
    require!(total_cycles > 0, DcaError::InvalidTotalCycles);

    let total_deposit = amount_per_cycle
        .checked_mul(total_cycles)
        .ok_or(DcaError::MathOverflow)?;

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.owner_input_ata.to_account_info(),
                to: ctx.accounts.input_vault.to_account_info(),
                authority: ctx.accounts.owner.to_account_info(),
            },
        ),
        total_deposit,
    )?;

    let now = Clock::get()?.unix_timestamp;
    let position = &mut ctx.accounts.position;
    position.owner = ctx.accounts.owner.key();
    position.input_mint = ctx.accounts.input_mint.key();
    position.output_mint = ctx.accounts.output_mint.key();
    position.amount_per_cycle = amount_per_cycle;
    position.min_out_per_cycle = min_out_per_cycle;
    position.interval_seconds = interval_seconds;
    position.cycles_remaining = total_cycles;
    position.last_execution_ts = now;
    position.nonce = nonce;
    position.bump = ctx.bumps.position;
    position._reserved = [0u8; 64];

    emit!(DcaCreated {
        position: position.key(),
        owner: position.owner,
        input_mint: position.input_mint,
        output_mint: position.output_mint,
        amount_per_cycle,
        min_out_per_cycle,
        total_cycles,
        interval_seconds,
    });

    Ok(())
}
