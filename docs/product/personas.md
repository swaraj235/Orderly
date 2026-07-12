# Orderly — User Personas

---

## Persona 1: The Customer

**Name:** Priya, 24, software engineer, eating with two colleagues.

### Context
Priya visits a restaurant for lunch on a weekday. She is time-constrained. She wants to order quickly, get clear visibility on her order status, and leave without unnecessary waiting.

### Current Pain Points
- Has to wait 10–15 minutes for a waiter to notice her table.
- Must repeat the order because the waiter misheard an item or modifier.
- Has no way to know if the kitchen received her order or when it will be ready.
- Cannot add a forgotten item without summoning a waiter again.
- Requesting the bill adds another 5–10 minutes of waiting.
- The physical bill sometimes has errors she cannot easily verify.

### Goals
- See the full menu immediately after sitting down, without waiting.
- Order at her own pace, including checking dietary information and modifiers.
- Know that her order has been received and see its status update in real time.
- Add more items mid-meal without flagging down a waiter.
- Request the bill and immediately see an itemized breakdown of what the table ordered.
- Pay without waiting for a card machine or making change.

### Non-Goals (MVP)
- Priya does not want to create an account to order food.
- Priya does not need to split the bill through Orderly in MVP — the itemized bill lets the group split it themselves.
- Priya does not want a complex app experience.

---

## Persona 2: The Waiter

**Name:** Ravi, 29, senior server at a medium-busy restaurant.

### Context
Ravi manages approximately 8 to 12 tables during a busy lunch shift. He is constantly moving.

### Current Pain Points
- Takes orders verbally and risks misunderstanding modifiers or special instructions.
- Has no central view of which tables have pending requests or which orders are ready to serve.
- When multiple orders come in simultaneously, Ravi must prioritise manually and sometimes forgets a table.
- Coordinating a bill with a cashier involves unnecessary back-and-forth.

### Goals
- See all active tables and their current state at a glance on his device.
- Receive an immediate notification when a customer places an order, requests help, or asks for the bill.
- Know exactly which items are ready to serve without walking to the kitchen.
- Close table sessions and confirm payment without paperwork.
- Spend more time on customer interaction and less on logistics.

### Non-Goals
- Ravi does not manage the menu or handle payment gateway configurations. That is the manager's job.
- The dashboard must work on a low-end Android device.

---

## Persona 3: The Kitchen Staff Member

**Name:** Amol, 35, head line cook.

### Context
Amol works in a loud, fast-paced kitchen. He needs a clear, always-visible display of what to prepare and in what order.

### Current Pain Points
- Handwritten tickets arrive disordered with illegible handwriting.
- There is no clear indication of which orders are most urgent.
- Special instructions are frequently missed or misread.
- No mechanism to push back on an order (e.g. item unavailable) without leaving the kitchen.

### Goals
- See incoming orders on a large, always-on display, sorted by elapsed time.
- See table number, item names, quantities, modifiers, and special instructions clearly.
- Mark orders as ACCEPTED, PREPARING, and READY with a single tap.
- Mark an item as unavailable so it stops appearing on the customer menu.

### Non-Goals
- Amol does not manage menu content, pricing, or staff accounts.
- The KDS must tolerate a grease-covered tablet — large tap targets, minimal precision required.

---

## Persona 4: The Restaurant Manager

**Name:** Deepa, 41, owner-manager of a 40-cover restaurant.

### Context
Deepa manages day-to-day operations, configures the menu, manages staff, and reviews sales. She is the highest-privileged role within Orderly (MANAGER role). Platform administration (onboarding the restaurant into Orderly) is handled by the Orderly platform operator, not by Deepa.

### Current Pain Points
- Updating the physical menu requires reprinting cards.
- She cannot see live restaurant state without walking the floor.
- Staff account management and shifts are handled informally.
- End-of-day reconciliation is time-consuming.

### Goals
- Manage the full menu (categories, items, prices, modifiers, availability) from one interface.
- Create and manage staff accounts (WAITER, KITCHEN) and reset credentials.
- Generate and print QR codes for each table.
- View live table status and active sessions during service.
- Access order history and basic sales summaries.
- Configure tax rates and service charges.

### Non-Goals
- Deepa does not need a complex analytics platform in MVP. Basic summaries are sufficient.
- Deepa is not managing multiple branches in MVP.
