// Helpers shared by the chat page and the staff page.

// Builds an element. Text is always set as text, so data can never run as code.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

const rupees = (amount) => "₹" + Number(amount).toLocaleString("en-IN");

const initials = (name) => name.split(" ").map((part) => part[0]).join("").slice(0, 2);

const niceDate = (value) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";

function badge(text, kind) {
  return el("span", { class: `badge ${kind}`, text });
}

// Order cards and chat bubbles, used by the customer chat and the staff assistant.
const ORDER_STEPS = ["processing", "shipped", "delivered"];

function tracker(status) {
  const reached = ORDER_STEPS.indexOf(status);
  return el("div", { class: "tracker" }, ...ORDER_STEPS.map((step, index) =>
    el("span", { class: index <= reached ? "step done" : "step", text: step })));
}

// "extra" is whatever goes under the details of an opened card.
function orderCard(order, open, onToggle, ...extra) {
  const head = el("button", {
    class: "order-head", type: "button", "aria-expanded": open, onclick: onToggle,
  },
    el("span", { class: "order-title" },
      el("strong", { text: order.item }),
      el("small", { text: `#${order.id} · ${niceDate(order.ordered_on)}`
        + (order.who ? ` · ${order.who}` : "") })),
    el("span", { class: "order-side" },
      el("strong", { text: rupees(order.amount) }),
      order.refund_status
        ? badge(`refund ${order.refund_status}`, order.refund_status)
        : badge(order.status, order.status),
      order.final_sale ? badge("final sale", "final-sale") : null));

  if (!open) return el("div", { class: "order" }, head);

  return el("div", { class: "order open" }, head,
    tracker(order.status),
    el("p", { class: "muted", text:
      order.delivered_on ? `Delivered ${niceDate(order.delivered_on)}` : "Not delivered yet" }),
    order.final_sale
      ? el("p", { class: "notice", text: "Final sale: this item cannot be returned or refunded." })
      : null,
    order.refund_reason
      ? el("p", { class: "explanation" }, el("strong", { text: "Refund reason: " }), order.refund_reason)
      : null,
    order.staff_message
      ? el("p", { class: "explanation staff-note" }, el("strong", { text: "Message from staff: " }), order.staff_message)
      : null,
    order.staff_note
      ? el("p", { class: "explanation staff-note" }, el("strong", { text: "Staff note: " }), order.staff_note)
      : null,
    ...extra);
}

function addBubble(chat, text, kind, at = new Date()) {
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const bubble = el("div", { class: "bubble", text });
  chat.append(el("div", { class: `message ${kind}` }, bubble, el("small", { text: time })));
  chat.scrollTop = chat.scrollHeight;
  return bubble;
}

// Fills the "past chats" list. The empty value means a new chat.
function fillHistory(select, chats, current) {
  select.replaceChildren(new Option("New chat", ""), ...chats.map((c) => {
    const day = new Date(c.last_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    return new Option(`${day}: ${c.title}`, c.id);
  }));
  select.value = current || "";
}

function typingDots() {
  return el("span", { class: "typing", "aria-label": "Assistant is typing" },
    el("i"), el("i"), el("i"));
}

// Light and dark theme, remembered in this browser.
const root = document.documentElement;
root.dataset.theme = localStorage.getItem("theme")
  || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

document.getElementById("theme").onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
};
