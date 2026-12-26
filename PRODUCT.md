# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Twiggy serves diners choosing a meal in six Indian cities. The main task is to
find a dish that fits the diner's diet, exclusions, time and budget. A diner
can ask Genie for ideas or browse and compare dishes independently.

## Product Purpose

Let a diner go from a craving to a reviewed, explicitly confirmed simulated
order. No money is collected and no food is delivered.

## Positioning

Genie and menu search use the same catalogue, cart and checkout rules. Saved
preferences and temporary order limits serve different purposes. Removing a
temporary constraint must leave saved exclusions intact.

## Operating Context

The browser and MCP clients share the ordering service. The menu remains
available when conversational search is offline. A browser can offer voice
input and read-back when supported.

## Capabilities and Constraints

- Menu data cannot establish whether cross-contact occurred. Illustrations
  are not evidence of ingredients.
- Keep one restaurant per cart. Show charges, estimated delivery, serving
  quantities and the total in rupees before placing an order.
- Changing a limit does not confirm an order. Orders over ₹2,000 require
  a second confirmation. Preserve the checkout, cancellation and reorder checks.

## Brand Commitments

Twiggy is the ordering service. Genie is its conversational assistant.
Use direct, specific wording that explains what each action changes.

## Evidence on Hand

The [screenshots](docs/screenshots/), [browser tests](web/tests/) and
[published evaluation](evals/reports/) document the simulated experience.
No production usage or conversion figures were supplied.

## Product Principles

- Keep the next action reachable without losing the selected dish.
- Show the active limits where the diner makes a choice.
- Make review, consent and recovery explicit.

## Accessibility & Inclusion

Support touch, keyboard, enlarged text, reduced motion and light and dark
appearance. Keep visible labels, focus restoration and accessible status
announcements. Dictation must remain editable before sending.
