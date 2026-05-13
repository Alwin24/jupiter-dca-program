use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Mint, Token, TokenAccount, Transfer},
};

use crate::{constants::POSITION_SEED, events::OutputClaimed, state::Position};

#[derive(Accounts)]
pub struct ClaimOutput<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        has_one = owner,
        has_one = output_mint,
    )]
    pub position: Account<'info, Position>,

    pub output_mint: Account<'info, Mint>,

    #[account(
        mut,
        associated_token::mint = output_mint,
        associated_token::authority = position,
    )]
    pub output_vault: Account<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = owner,
        associated_token::mint = output_mint,
        associated_token::authority = owner,
    )]
    pub owner_output_ata: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn claim_output_handler(ctx: Context<ClaimOutput>) -> Result<()> {
    let amount = ctx.accounts.output_vault.amount;
    if amount == 0 {
        return Ok(());
    }

    let owner_key = ctx.accounts.position.owner;
    let nonce_bytes = ctx.accounts.position.nonce.to_le_bytes();
    let bump_arr = [ctx.accounts.position.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        POSITION_SEED,
        owner_key.as_ref(),
        nonce_bytes.as_ref(),
        &bump_arr,
    ]];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.output_vault.to_account_info(),
                to: ctx.accounts.owner_output_ata.to_account_info(),
                authority: ctx.accounts.position.to_account_info(),
            },
            signer_seeds,
        ),
        amount,
    )?;

    emit!(OutputClaimed {
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        amount,
    });

    Ok(())
}
