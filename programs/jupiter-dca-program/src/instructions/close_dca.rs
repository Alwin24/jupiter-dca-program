use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};

use crate::{constants::POSITION_SEED, events::DcaClosed, state::Position};

#[derive(Accounts)]
pub struct CloseDca<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        mut,
        has_one = owner,
        has_one = input_mint,
        has_one = output_mint,
        close = owner,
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

    #[account(
        init_if_needed,
        payer = owner,
        associated_token::mint = input_mint,
        associated_token::authority = owner,
    )]
    pub owner_input_ata: Account<'info, TokenAccount>,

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

pub fn close_dca_handler(ctx: Context<CloseDca>) -> Result<()> {
    let input_returned = ctx.accounts.input_vault.amount;
    let output_returned = ctx.accounts.output_vault.amount;

    let owner_key = ctx.accounts.position.owner;
    let nonce_bytes = ctx.accounts.position.nonce.to_le_bytes();
    let bump_arr = [ctx.accounts.position.bump];
    let signer_seeds: &[&[&[u8]]] = &[&[
        POSITION_SEED,
        owner_key.as_ref(),
        nonce_bytes.as_ref(),
        &bump_arr,
    ]];

    if input_returned > 0 {
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.input_vault.to_account_info(),
                    to: ctx.accounts.owner_input_ata.to_account_info(),
                    authority: ctx.accounts.position.to_account_info(),
                },
                signer_seeds,
            ),
            input_returned,
        )?;
    }

    if output_returned > 0 {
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
            output_returned,
        )?;
    }

    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        CloseAccount {
            account: ctx.accounts.input_vault.to_account_info(),
            destination: ctx.accounts.owner.to_account_info(),
            authority: ctx.accounts.position.to_account_info(),
        },
        signer_seeds,
    ))?;

    token::close_account(CpiContext::new_with_signer(
        ctx.accounts.token_program.to_account_info(),
        CloseAccount {
            account: ctx.accounts.output_vault.to_account_info(),
            destination: ctx.accounts.owner.to_account_info(),
            authority: ctx.accounts.position.to_account_info(),
        },
        signer_seeds,
    ))?;

    emit!(DcaClosed {
        position: ctx.accounts.position.key(),
        owner: ctx.accounts.owner.key(),
        input_returned,
        output_returned,
    });

    Ok(())
}
