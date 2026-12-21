# Lumo Store support handbook (fictional)
## Payments
- E-417 at checkout, EU cards: the bank's 3DS check times out. Fix: set the issuer timeout to 12 seconds in Payments > Issuer. Do not retry the charge by hand, because the customer may be billed twice. Applies to Visa and Mastercard issued in the EU.
- E-471 at checkout, US cards: the postcode check fails when a nine-digit ZIP is entered. Fix: turn on "Trim ZIP to five digits" in Payments > Address check. This is unrelated to 3DS.
- E-402 at checkout, any card: the card has insufficient funds. Ask the customer to use another card. Never ask for card numbers in chat.
- Apple Pay button missing: the domain file has expired. Fix: re-verify the domain in Payments > Wallets. It takes up to ten minutes to reappear.
- Duplicate charges: look for two captures with one order number. Void the later capture. If it has settled, refund it and mark the order "duplicate".
- Refunds over 200 euros need approval from the finance lead before they are sent. Smaller refunds can be sent by any agent.
- Refund not received: card refunds take five to ten working days. After ten, send the customer the ARN from the refund page.
## Accounts
- Login loop on Safari 19: the session cookie is set to strict. Fix: set SameSite=Lax on the session cookie in Accounts > Sessions, then ask the customer to sign in again.
- Password email not arriving: check the bounce list in Accounts > Email. Remove the address and resend. Company mail filters are the usual reason for a second failure.
- Locked account: accounts lock after eight wrong passwords and unlock after 30 minutes. An agent can unlock sooner after checking the order number and postcode.
- Changing an email address: the customer must confirm from both the old and the new address. If the old one is gone, escalate to Trust.
- Account deletion: requests finish in 14 days. Open orders must be delivered or cancelled first.
## Gift cards and discounts
- Gift card shows a zero balance: the balance cache is stale. Fix: clear the key giftcard:balance in Tools > Cache. The money is not lost, so do not issue a new card.
- Gift card will not combine with a code: this is by design. One discount code per order; gift cards are applied after it.
- Expired code: marketing can extend a code by up to seven days. Agents cannot create codes.
- Student discount refused: the check needs a university email address. A photo of a student card is not accepted.
## Orders and delivery
- Order stuck on "Packing" for over 24 hours: the warehouse message was dropped. Fix: press "Resend to warehouse" on the order page once. Pressing it twice ships two parcels.
- Tracking number not found: carriers need up to 24 hours to show a new parcel. After that, open a carrier trace.
- Parcel marked delivered but missing: ask the customer to check with neighbours, wait two working days, then open a claim. Photos of the door are helpful.
- Address change: possible until the order says "Packing". After that, the customer must redirect the parcel with the carrier.
- International duties: the customer pays duties outside the EU. The amount is not known in advance.
- Returns: 30 days from delivery, unused, with the label from the returns page. Sale items can be returned for store credit only.
## Stock and catalogue
- The nightly stock sync runs at 02:00 UTC. Never restart it while it is running, or all counts reset to zero.
- Item shows in stock but cannot be bought: the reservation did not expire. Fix: release reservations older than 60 minutes in Stock > Holds.
- Wrong price on a product page: prices update every 15 minutes. If it is still wrong, purge the page in Tools > Cache.
- Missing size chart: the brand has not supplied one. Do not guess a size; offer free returns instead.
## Escalation
- Anything about safety, injury or a legal letter goes to Trust at once. Do not reply to the customer first.
- Outages affecting more than 20 customers go to the on-call engineer through the pager, not by email.
