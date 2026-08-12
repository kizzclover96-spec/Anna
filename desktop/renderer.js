// renderer.js

const FACE_SVG = `
  <svg viewBox="0 0 100 100" class="anna-face" aria-hidden="true">
    <ellipse cx="17" cy="56" rx="4.5" ry="6.5" fill="#c17c42"/>
    <ellipse cx="83" cy="56" rx="4.5" ry="6.5" fill="#c17c42"/>
    <circle cx="50" cy="56" r="33" fill="#dc9a58"/>
    <g fill="#4a2416">
      <circle cx="50" cy="17" r="15"/><circle cx="37" cy="21" r="10"/><circle cx="63" cy="21" r="10"/>
      <circle cx="50" cy="9" r="10"/><circle cx="28" cy="30" r="8"/><circle cx="72" cy="30" r="8"/>
      <circle cx="22" cy="42" r="7"/><circle cx="78" cy="42" r="7"/><circle cx="33" cy="32" r="6.5"/><circle cx="67" cy="32" r="6.5"/>
    </g>
    <path d="M20 46 C 24 30, 38 24, 50 24 C 62 24, 76 30, 80 46 C 74 36, 62 32, 50 32 C 38 32, 26 36, 20 46 Z" fill="#4a2416"/>
    <path d="M32 46 Q39 41 46 45" stroke="#3a1c10" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <path d="M54 45 Q61 41 68 46" stroke="#3a1c10" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <ellipse cx="39" cy="55" rx="6.4" ry="5.2" fill="#fff"/><ellipse cx="61" cy="55" rx="6.4" ry="5.2" fill="#fff"/>
    <circle cx="39.5" cy="55.5" r="3.6" fill="#5c3a1e"/><circle cx="61.5" cy="55.5" r="3.6" fill="#5c3a1e"/>
    <circle cx="40.5" cy="54" r="1.1" fill="#fff"/><circle cx="62.5" cy="54" r="1.1" fill="#fff"/>
    <g fill="none" stroke="#b8863f" stroke-width="2">
      <circle cx="39" cy="55" r="10.5"/><circle cx="61" cy="55" r="10.5"/>
      <line x1="49.5" y1="55" x2="50.5" y2="55"/><line x1="28.5" y1="53" x2="19" y2="52"/><line x1="71.5" y1="53" x2="81" y2="52"/>
    </g>
    <ellipse cx="31" cy="64" rx="5.5" ry="3" fill="#e0673f" opacity="0.28"/>
    <ellipse cx="69" cy="64" rx="5.5" ry="3" fill="#e0673f" opacity="0.28"/>
    <path d="M43 71 Q50 75 57 71 Q50 74.5 43 71 Z" fill="#c9573f"/>
  </svg>`;

const promptGroups = [
  { keywords: ["hi", "hello", "hey", "yo", "sup"], replies: ["Hey! Good to see you.", "Hi there — how's your day going?", "Hey hey, what's on your mind?"] },
  { keywords: ["how are you", "how's it going", "how you doing"], replies: ["I'm doing good, thanks for asking! How about you?", "Can't complain — just here, ready to chat. How are you holding up?", "Pretty steady today. What about you?"] },
  { keywords: ["tired", "exhausted", "sleepy", "no energy"], replies: ["Ugh, that's the worst. Sounds like you could use an early night.", "Being tired makes everything feel ten times harder. Take it easy on yourself today.", "I hear you — some days just drain the battery faster than others."] },
  { keywords: ["stressed", "anxious", "overwhelmed", "worried"], replies: ["That sounds like a lot to carry. Want to talk through what's weighing on you?", "Totally understandable to feel that way. One thing at a time usually helps.", "I get it — when everything piles up at once it's hard to breathe."] },
  { keywords: ["happy", "excited", "great news", "good day"], replies: ["That's awesome, I love hearing that!", "Yes! Love that energy — tell me more.", "That's such good news, you deserve it."] },
  { keywords: ["sad", "down", "upset", "not okay", "not good"], replies: ["I'm sorry you're feeling that way. I'm here if you want to talk it out.", "That sounds tough. You don't have to have it all figured out right now.", "Sending you a virtual hug — want to tell me what's going on?"] },
  { keywords: ["bored", "nothing to do"], replies: ["Classic. Sometimes boredom just means your brain wants something new to chew on.", "Might be a sign to go do something with your hands — walk, draw, cook, anything."] },
  { keywords: ["work", "job", "boss", "meeting", "deadline"], replies: ["Work stuff can really eat up the day. What's on your plate right now?", "Deadlines have a way of sneaking up. You've got this though."] },
  { keywords: ["love", "relationship", "crush", "dating"], replies: ["Ooh, tell me more — this sounds interesting.", "Matters of the heart are never simple, huh."] },
  { keywords: ["thanks", "thank you", "appreciate"], replies: ["Of course, anytime!", "You're very welcome.", "Happy to help — that's what I'm here for."] },
  { keywords: ["bye", "goodbye", "see you", "talk later"], replies: ["Take care! I'll be here when you're back.", "See you soon — talk later!"] },
];

const fillers = ["Hm,", "Okay,", "Oh —", "Mm,", "Right,", "Well,"];

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function withOccasionalFiller(reply) {
  if (Math.random() >= 0.25) return reply;
  const filler = pickRandom(fillers);
  return `${filler} ${reply.charAt(0).toLowerCase()}${reply.slice(1)}`;
}

async function getResponse(userText) {
  const knowledge = await window.annaAPI.getKnowledge();
  const lower = userText.toLowerCase();
  const hits = knowledge.filter((entry) => lower.includes(entry.keyword.toLowerCase()));
  if (hits.length > 0) return withOccasionalFiller(pickRandom(hits).response);

  const matchedGroup = promptGroups.find((group) => group.keywords.some((k) => lower.includes(k)));
  if (matchedGroup) return withOccasionalFiller(pickRandom(matchedGroup.replies));

  return null;
}

function typingDelay() {
  return 500 + Math.random() * 700;
}

function pickHighlightIcon(text) {
  if (/\?/.test(text)) return "❓";
  if (/\d/.test(text)) return "🔢";
  if (text.length > 140) return "📖";
  if (/!/.test(text)) return "✨";
  return "💭";
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------------------------------------------------------------------

const root = document.getElementById("anna-root");
let position = { x: window.innerWidth - 90, y: window.innerHeight - 220 };
let hintTimeout;
let chatOpen = false;

const orbBtn = document.createElement("button");
orbBtn.className = "anna-orb-btn anna-hit-area";
orbBtn.innerHTML = `<span class="anna-hint"></span><div class="anna-orb">${FACE_SVG}</div>`;
root.appendChild(orbBtn);

const chatEl = document.createElement("div");
chatEl.className = "anna-chat anna-hit-area";
chatEl.innerHTML = `
  <div class="anna-chat-head">
    <span>Ask Anna</span>
    <button class="anna-chat-close" aria-label="Close">✕</button>
  </div>
  <div class="anna-chat-row">
    <input class="anna-chat-input" placeholder="Ask something…" />
    <button class="anna-chat-send" disabled aria-label="Send">➤</button>
  </div>
  <div class="anna-chat-body"></div>
`;
root.appendChild(chatEl);

const input = chatEl.querySelector(".anna-chat-input");
const sendBtn = chatEl.querySelector(".anna-chat-send");
const closeBtn = chatEl.querySelector(".anna-chat-close");
const body = chatEl.querySelector(".anna-chat-body");
const hintEl = orbBtn.querySelector(".anna-hint");

function applyPosition() {
  orbBtn.style.left = `${position.x}px`;
  orbBtn.style.top = `${position.y}px`;

  const chatTop = Math.min(Math.max(position.y + 64, 20), window.innerHeight - 220);
  const chatLeft = Math.min(Math.max(position.x - 40, 16), window.innerWidth - 280);
  chatEl.style.top = `${chatTop}px`;
  chatEl.style.left = `${chatLeft}px`;
}
applyPosition();

function toggleChat() {
  chatOpen = !chatOpen;
  chatEl.classList.toggle("anna-open", chatOpen);
}

orbBtn.addEventListener("click", toggleChat);
closeBtn.addEventListener("click", toggleChat);

input.addEventListener("input", () => {
  sendBtn.disabled = !input.value.trim();
});
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleAsk();
});
sendBtn.addEventListener("click", handleAsk);

async function handleAsk() {
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  sendBtn.disabled = true;

  body.innerHTML = `<div class="anna-response anna-response--short"><span style="opacity:.6">thinking…</span></div>`;

  await new Promise((resolve) => window.setTimeout(resolve, typingDelay()));
  const answer = await getResponse(text);

  if (answer) {
    body.innerHTML = `<div class="anna-response ${answer.length > 90 ? "anna-response--long" : "anna-response--short"}">${escapeHtml(answer)}</div>`;
  } else {
    renderTeachForm(text);
  }
}

function renderTeachForm() {
  body.innerHTML = `
    <div class="anna-response anna-response--long">I don't know how to answer that yet — mind teaching me?</div>
    <div class="anna-teach">
      <input class="anna-teach-keyword" placeholder="Keyword to watch for" />
      <textarea class="anna-teach-response" rows="2" placeholder="Preferred response"></textarea>
      <button class="anna-teach-save" disabled>Save</button>
    </div>
  `;

  const keywordInput = body.querySelector(".anna-teach-keyword");
  const responseInput = body.querySelector(".anna-teach-response");
  const saveBtn = body.querySelector(".anna-teach-save");

  function refresh() {
    saveBtn.disabled = !keywordInput.value.trim() || !responseInput.value.trim();
  }
  keywordInput.addEventListener("input", refresh);
  responseInput.addEventListener("input", refresh);

  saveBtn.addEventListener("click", async () => {
    const entry = { keyword: keywordInput.value.trim(), response: responseInput.value.trim() };
    if (!entry.keyword || !entry.response) return;
    await window.annaAPI.saveKnowledge(entry);
    body.innerHTML = `<div class="anna-response anna-response--long">Got it — I'll remember that. ${escapeHtml(entry.response)}</div>`;
  });
}

// Clipboard-driven movement: main.js watches the OS clipboard and tells us
// when something new was copied, plus where the cursor was at the time.
window.annaAPI.onSelection(({ text, point }) => {
  position = {
    x: Math.min(Math.max(point.x + 24, 16), window.innerWidth - 74),
    y: Math.min(Math.max(point.y - 20, 20), window.innerHeight - 90),
  };
  applyPosition();

  hintEl.textContent = pickHighlightIcon(text);
  hintEl.style.display = "block";
  window.clearTimeout(hintTimeout);
  hintTimeout = window.setTimeout(() => {
    hintEl.style.display = "none";
  }, 2600);
});

window.annaAPI.onToggleVisibility(() => {
  root.classList.toggle("anna-hidden");
});

window.annaAPI.onShow(() => {
  root.classList.remove("anna-hidden");
});

// Click-through management: the window ignores mouse events everywhere
// except when the cursor is over the orb or the open chat panel.
document.addEventListener("mousemove", (e) => {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const overInteractive = Boolean(el && el.closest(".anna-hit-area"));
  window.annaAPI.setIgnoreMouse(!overInteractive);
});
