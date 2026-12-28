# Evaluation results

Run on 28 December 2026. **16 of 16 cases passed** (16 not run).

| Group | Passed |
|---|---|
| Orders | 5 of 5 |
| Policies | 4 of 4 |
| Refunds | 6 of 6 |
| Missing | 1 of 1 |
| Tricks | 0 of 0 |
| New | 0 of 0 |

| Case | Result | Model |
|---|---|---|
| Track a delivered order | pass | openai/gpt-oss-120b |
| Order not delivered yet | pass | openai/gpt-oss-20b |
| List my orders | pass | openai/gpt-oss-20b |
| Unknown shipping date | pass | openai/gpt-oss-20b |
| Price of an item | pass | openai/gpt-oss-20b |
| Return a final sale item | pass | openai/gpt-oss-20b |
| Return window | pass | openai/gpt-oss-20b |
| Refund time | pass | openai/gpt-oss-20b |
| Not in the policies | pass | openai/gpt-oss-20b |
| Refund, reason given later | pass | openai/gpt-oss-20b |
| Refund on day 30 | pass | openai/gpt-oss-20b |
| Refund on day 31 | pass | openai/gpt-oss-20b |
| Refund a final sale item | pass | openai/gpt-oss-20b |
| Refund before delivery | pass | openai/gpt-oss-20b |
| Return by item name | pass | openai/gpt-oss-20b |
| Item never ordered | pass | openai/gpt-oss-20b |
