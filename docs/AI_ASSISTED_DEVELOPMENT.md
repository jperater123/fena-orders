# AI-assisted development

I used ChatGPT during development and Codex to continue in the existing repository. Codex helped plan tickets, implement changes, and run tests. I approved the scope, asked for explanations, and manually checked key API flows.

## Examples from the project

- **Planning.** I asked Codex to “Inspect my existing codebase first” and “Work on one ticket at a time.” When the backlog and handoff differed, I approved keeping the product page focused on browsing and handling product selection in checkout. [Development handoff](FENA_HANDOFF.md#checkpoint)
- **Fixing a bug.** Testing showed that the original customer lookup could interpret some email characters as a pattern. Codex changed it to compare the full address with case ignored. I tried the lookup in my API client and confirmed it worked. [Checkout tests](../server/test/catalog-checkout.test.ts)
- **Testing payments.** I asked for step-by-step instructions, reported a `201` response and an `invalid-outcome` error during testing, and confirmed the check worked. The automated tests also cover repeated requests and competing payment attempts. [Payment tests](../server/test/payment-simulation.test.ts)
