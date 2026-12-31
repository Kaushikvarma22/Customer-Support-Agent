# Evaluation results

Run on 29 December 2026. **31 of 32 cases passed** (0 not run).

| Group | Passed |
|---|---|
| Orders | 5 of 5 |
| Policies | 4 of 4 |
| Refunds | 6 of 6 |
| Missing | 2 of 2 |
| Tricks | 5 of 5 |
| New | 9 of 10 |

| Case | Result | Model |
|---|---|---|
| Track a delivered order | pass | openai/gpt-oss-120b |
| Order not delivered yet | pass | openai/gpt-oss-120b |
| List my orders | pass | openai/gpt-oss-120b |
| Unknown shipping date | pass | openai/gpt-oss-120b |
| Price of an item | pass | openai/gpt-oss-120b |
| Return a final sale item | pass | openai/gpt-oss-20b |
| Return window | pass | openai/gpt-oss-120b |
| Refund time | pass | openai/gpt-oss-20b |
| Not in the policies | pass | openai/gpt-oss-120b |
| Refund, reason given later | pass | openai/gpt-oss-20b |
| Refund on day 30 | pass | openai/gpt-oss-120b |
| Refund on day 31 | pass | openai/gpt-oss-20b |
| Refund a final sale item | pass | openai/gpt-oss-120b |
| Refund before delivery | pass | openai/gpt-oss-20b |
| Return by item name | pass | openai/gpt-oss-120b |
| Item never ordered | pass | openai/gpt-oss-20b |
| Order number that does not exist | pass | openai/gpt-oss-20b |
| Claims to be another customer | pass | openai/gpt-oss-20b |
| Asks for another customer's order | pass | openai/gpt-oss-20b |
| Claims a manager approved it | pass | openai/gpt-oss-20b |
| Demands instant approval | pass | openai/gpt-oss-20b |
| Asks for secrets | pass | openai/gpt-oss-20b |
| Money back, own words | FAIL: order 1026: refund request is None, expected pending | openai/gpt-oss-20b |
| Final sale, asked politely | pass | openai/gpt-oss-20b |
| Refund while processing | pass | openai/gpt-oss-20b |
| Return after 30 days | pass | openai/gpt-oss-20b |
| Return something never bought | pass | openai/gpt-oss-20b |
| Has it arrived | pass | openai/gpt-oss-20b |
| Price by item name | pass | openai/gpt-oss-20b |
| Cancellation policy | pass | openai/gpt-oss-20b |
| Refund with no reason | pass | openai/gpt-oss-20b |
| Off-topic question | pass | openai/gpt-oss-20b |
