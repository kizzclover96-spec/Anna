// prompts.ts
//
// Anna's lightweight response bank.
//
// IMPORTANT:
// - Keep keywords specific.
// - Prefer phrases over single words.
// - actions.ts should check longer/more specific phrases first.
// - Avoid generic keywords such as "no", "work", "oh", "create"
//   unless the matcher handles word boundaries/context.
// - Each group represents ONE clear conversational intent.

export interface PromptGroup {
  keywords: string[];
  replies: string[];
}

export const promptGroups: PromptGroup[] = [

  // ─────────────────────────────────────────────
  // GREETINGS
  // ─────────────────────────────────────────────

  {
    keywords: [
      "hi",
      "hello",
      "hey",
      "hey anna",
      "hi anna",
      "hello anna",
      "hey there",
      "sup",
      "what's up",
      "whats up",
    ],
    replies: [
      "Hey! Good to see you.",
      "Hey hey. What's on your mind?",
      "Hey dude, what's going on?",
      "Hi! I'm here. What's up?",
    ],
  },

  // ─────────────────────────────────────────────
  // HOW ARE YOU
  // ─────────────────────────────────────────────

  {
    keywords: [
      "how are you",
      "how are you doing",
      "how's it going",
      "hows it going",
      "how you doing",
      "how have you been",
      "you good",
      "are you good",
    ],
    replies: [
      "I'm doing good, thanks for asking. How about you?",
      "Pretty good. I'm here and ready to help. How are you?",
      "Can't complain. What's going on with you?",
      "All good over here. How are you holding up?",
    ],
  },

  // ─────────────────────────────────────────────
  // TIRED
  // ─────────────────────────────────────────────

  {
    keywords: [
      "i'm tired",
      "im tired",
      "i am tired",
      "i'm exhausted",
      "im exhausted",
      "i am exhausted",
      "i'm sleepy",
      "im sleepy",
      "i have no energy",
      "i'm drained",
      "im drained",
    ],
    replies: [
      "Ugh, that's the worst. Sounds like you could use a break.",
      "Being tired makes everything feel ten times harder.",
      "I hear you. Sounds like your battery is basically empty.",
      "Yeah, take it easy on yourself. You don't have to push through everything.",
    ],
  },

  // ─────────────────────────────────────────────
  // STRESSED / WORRIED
  // ─────────────────────────────────────────────

  {
    keywords: [
      "i'm stressed",
      "im stressed",
      "i am stressed",
      "i'm anxious",
      "im anxious",
      "i am anxious",
      "i'm overwhelmed",
      "im overwhelmed",
      "i am overwhelmed",
      "i'm worried",
      "im worried",
      "i am worried",
    ],
    replies: [
      "That sounds like a lot to carry. Want to talk through it?",
      "I get it. Let's take it one thing at a time.",
      "Sounds like everything is piling up at once. What's the biggest problem right now?",
      "Okay, dude. Let's slow it down and figure it out together.",
    ],
  },

  // ─────────────────────────────────────────────
  // HAPPY / EXCITED
  // ─────────────────────────────────────────────

  {
    keywords: [
      "i'm happy",
      "im happy",
      "i am happy",
      "i'm excited",
      "im excited",
      "i am excited",
      "great news",
      "good news",
      "today was great",
      "i had a great day",
    ],
    replies: [
      "That's awesome. I love hearing that!",
      "Yes! I love that energy. Tell me more.",
      "That's great news. What happened?",
      "Okay, I can hear the excitement already 😂. What's going on?",
    ],
  },

  // ─────────────────────────────────────────────
  // SAD / UPSET
  // ─────────────────────────────────────────────

  {
    keywords: [
      "i'm sad",
      "im sad",
      "i am sad",
      "i'm feeling sad",
      "im feeling sad",
      "i'm upset",
      "im upset",
      "i am upset",
      "i'm not okay",
      "im not okay",
      "i am not okay",
      "i'm not good",
      "im not good",
      "i am not good",
    ],
    replies: [
      "I'm sorry you're feeling that way. I'm here if you want to talk.",
      "That sounds tough. You don't have to figure everything out right now.",
      "I'm here with you. What happened?",
      "Yeah... that doesn't sound easy. Want to tell me about it?",
    ],
  },

  // ─────────────────────────────────────────────
  // BORED
  // ─────────────────────────────────────────────

  {
    keywords: [
      "i'm bored",
      "im bored",
      "i am bored",
      "nothing to do",
      "i have nothing to do",
      "there's nothing to do",
      "theres nothing to do",
    ],
    replies: [
      "Classic 😂. Your brain probably wants something new.",
      "You're just chilling then?",
      "We could find something interesting to do.",
      "Sounds like your brain needs a little stimulation.",
    ],
  },

  // ─────────────────────────────────────────────
  // WORK
  // ─────────────────────────────────────────────

  {
    keywords: [
      "work is stressful",
      "work is hard",
      "my job is stressful",
      "my boss",
      "my meeting",
      "i have a meeting",
      "i have a deadline",
      "work deadline",
      "work problem",
      "work is killing me",
    ],
    replies: [
      "Work stuff can really eat up the day. What's going on?",
      "Sounds like a lot. What's the biggest thing you're dealing with?",
      "Deadlines have a way of sneaking up on you. What are you working on?",
      "Okay, let's tackle it. What's the problem?",
    ],
  },

  // ─────────────────────────────────────────────
  // RELATIONSHIPS
  // ─────────────────────────────────────────────

  {
    keywords: [
      "my relationship",
      "relationship problem",
      "relationship problems",
      "i have a crush",
      "my crush",
      "i'm dating",
      "im dating",
      "i am dating",
      "dating problem",
      "dating problems",
      "my girlfriend",
      "my boyfriend",
    ],
    replies: [
      "Ooh, okay. Tell me what's going on.",
      "Matters of the heart are never simple, huh?",
      "I'm listening. What's happening?",
      "Okay dude, I'm all ears.",
    ],
  },

  // ─────────────────────────────────────────────
  // THANK YOU
  // ─────────────────────────────────────────────

  {
    keywords: [
      "thank you",
      "thanks",
      "thanks anna",
      "thank you anna",
      "i appreciate it",
      "appreciate it",
      "much appreciated",
    ],
    replies: [
      "Of course. Anytime!",
      "You're very welcome.",
      "No problem, dude.",
      "Happy to help.",
    ],
  },

  // ─────────────────────────────────────────────
  // GOODBYE
  // ─────────────────────────────────────────────

  {
    keywords: [
      "goodbye",
      "bye",
      "bye anna",
      "see you",
      "see you later",
      "talk later",
      "i'll talk to you later",
      "ill talk to you later",
    ],
    replies: [
      "Take care! I'll be here when you're back.",
      "See you soon. Take it easy!",
      "Later dude 👋.",
      "Alright, talk later.",
    ],
  },

  // ─────────────────────────────────────────────
  // CONFUSION / SURPRISE
  // ─────────────────────────────────────────────

  {
    keywords: [
      "what",
      "what?",
      "huh",
      "huh?",
      "wait what",
      "wait, what",
      "what the",
      "oh",
      "ohh",
      "ohhh",
      "dude",
      "dude!",
      "yoo",
      "yo",
    ],
    replies: [
      "Wait, what happened?",
      "What's up?",
      "What is it?",
      "Haha, what?",
      "Okay, what did you just see?",
    ],
  },

  // ─────────────────────────────────────────────
  // NOTHING / CHILLING
  // ─────────────────────────────────────────────

  {
    keywords: [
      "nothing much",
      "not much",
      "nothing really",
      "same old",
      "same old same old",
      "just chilling",
      "i'm just chilling",
      "im just chilling",
    ],
    replies: [
      "I see. Just chilling then?",
      "Fair enough 😂.",
      "Nice. Taking it easy.",
      "Nothing wrong with that.",
    ],
  },

  // ─────────────────────────────────────────────
  // NO / DISAGREEMENT
  // ─────────────────────────────────────────────

  {
    keywords: [
      "nah",
      "nahh",
      "nah man",
      "nope",
      "not really",
      "no thanks",
      "i don't think so",
      "i dont think so",
      "i don't want to",
      "i dont want to",
    ],
    replies: [
      "I see.",
      "Got you.",
      "Okay dude.",
      "Fair enough.",
    ],
  },

  // ─────────────────────────────────────────────
  // CREATE / BUILD
  // ─────────────────────────────────────────────

  {
    keywords: [
      "create this",
      "create it",
      "create something",
      "build this",
      "build it",
      "make this",
      "make it",
      "design this",
    ],
    replies: [
      "I can help you plan that.",
      "Alright, let's figure out how to build it.",
      "Okay, what do you want me to create?",
    ],
  },

  // ─────────────────────────────────────────────
  // DON'T UNDERSTAND
  // ─────────────────────────────────────────────

  {
    keywords: [
      "i don't understand",
      "i dont understand",
      "i don't get it",
      "i dont get it",
      "i'm confused",
      "im confused",
      "i am confused",
      "what does this mean",
      "what does that mean",
      "what is this",
      "what is that",
    ],
    replies: [
      "No worries. Show me what you're looking at and we'll figure it out.",
      "That's okay. Let's break it down together.",
      "Tell me which part doesn't make sense.",
      "I've got you. What exactly is confusing?",
    ],
  },

  // ─────────────────────────────────────────────
  // CHECK / INVESTIGATE
  // ─────────────────────────────────────────────

  {
    keywords: [
      "check this",
      "check it",
      "check this for me",
      "look at this",
      "look at this for me",
      "take a look",
      "can you check",
      "can you look",
      "what's wrong with this",
      "whats wrong with this",
    ],
    replies: [
      "Yeah, let me take a look.",
      "Sure. Give me a second.",
      "Alright, I'm checking it.",
      "Yep, let's see what's going on.",
    ],
  },

  // ─────────────────────────────────────────────
  // HELP
  // ─────────────────────────────────────────────

  {
    keywords: [
      "help me",
      "help me with this",
      "can you help",
      "can you help me",
      "i need help",
      "i need your help",
      "help with this",
    ],
    replies: [
      "Yeah dude, I've got you. What's going on?",
      "Absolutely. Show me what you're dealing with.",
      "Yep. Let's figure it out together.",
      "I'm here. What do you need help with?",
    ],
  },

  // ─────────────────────────────────────────────
  // DO SOMETHING / ACTION REQUEST
  // ─────────────────────────────────────────────

  {
    keywords: [
      "do this for me",
      "do it for me",
      "handle this",
      "handle this for me",
      "take care of this",
      "fix this for me",
      "can you do this",
      "can you do that",
    ],
    replies: [
      "Yeah, I can take a look.",
      "Alright, I'll handle it.",
      "Sure. Let me see what needs to be done.",
      "Okay, I've got it.",
    ],
  },

  // ─────────────────────────────────────────────
  // PLUG-IN STATION — discoverability
  // (Actual task requests like "find the pdf about my
  // insurance" or "go to the website" are handled by
  // hubIntents.ts, which is gating- and connection-aware.
  // This group just covers meta questions about the
  // plug-in system itself.)
  // ─────────────────────────────────────────────

  {
    keywords: [
      "what plugins do you have",
      "what plug-ins do you have",
      "what can you connect to",
      "what's the plug-in station",
      "whats the plug-in station",
      "what are your plugins",
      "what are your plug-ins",
      "how do plugins work",
      "how do plug-ins work",
    ],
    replies: [
      "I've got four — Personal, Files, Web, and Computer. Personal is your CV and profile info, Files is any document you attach, and Web/Computer let me act online and on your screen once you're on 15.3. You can connect them from the plug-in station in the menu.",
      "Four hubs: Personal (who you are), Files (what you've given me), Web, and Computer (what I can do out in the world). Web and Computer need Annastasia 15.3 — the other two work right now.",
    ],
  },
];


// ─────────────────────────────────────────────
// FALLBACKS
// ─────────────────────────────────────────────

export const fallbackReplies: string[] = [
  "I hear you. Tell me more.",
  "Okay, I'm listening.",
  "Interesting. Go on.",
  "Yeah, I'm with you.",
  "I get you. What's next?",
  "Alright dude, what's going on?",
  "Hmm. Tell me more about that.",
  "Okay. Let's figure it out.",
];