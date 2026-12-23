// Greetings, thanks and "ok"/"oh" are not questions. Sent to a small model with the page attached, they came back as a
// read-out of the page ("A battery (bat) … wire …"). They need no model at all: an instant, friendly reply. Pure.

const NORM = (s: string) => s.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim()

const GREETING = /^(hey|hi|hii+|hello|helo|yo|namaste|good (morning|afternoon|evening))( there| simblip| buddy| bro| friend)?( how are you( doing)?| how's it going| what's up| how do you do)?$/
const HOW_ARE_YOU = /^(how are you( doing)?|how's it going|what's up|sup|how do you do)$/
const THANKS = /^(thanks?( you)?( so much| a lot| very much)?|thank u|ty|cheers|great thanks|ok thanks|okay thanks)$/
const WHO = /^(who|what) (are|r) (you|u)$|^(are you|r u) (chat ?gpt|an? (ai|bot|robot|human|person)|human|real)$|^who (made|built|created|developed) (you|this|simblip)$|^what('s| is) your name$/
const WHAT_CAN = /^(what can (you|u) do|what (do|can) (you|u) (do|help( me)? with)|how can you help( me)?|help|help me|how do i use (you|this|simblip)|what is simblip)$/
const HOW_TO = /^(so )?(how|where) (do|can|to|should) ?(i|we|you)? (add|insert|put|place|make|draw|delete|remove|change|edit|move|run|start|stop|use|open|find) (a|an|the|my|some|new|this)? ?(new )?(graph|plot|slider|battery|resistor|bulb|wire|circuit|component|part|mass|ball|spring|note|text|shape|simulation|scene|object|page|tool)s?( (on|to|in) (the|this|my) (page|board|notebook))?$/
const ACK = /^(ok|okay|k|kk|oh|ohh+|ah|ahh+|hmm+|mm+|um+|uh+|cool|nice|great|got it|i see|alright|right|yes|yeah|yep|no|nope|wow|oh okay|oh ok|fine)$/
const BYE = /^(bye|goodbye|see you|see ya|good night|that's all|that is all)$/

/** A canned reply for small talk, or null when the message is a real request. */
export function smallTalk(prompt: string): string | null {
  const t = NORM(prompt)
  if (!t && prompt.trim()) return 'What would you like to know? Ask me a question, or tell me what to build.'
  if (!t || t.split(' ').length > 9) return null
  if (GREETING.test(t)) return /how|what's up|going/.test(t) ? "I'm doing well, thanks! What would you like to work on? Ask me a question, or show me a photo of one." : 'Hi! What would you like to work on? Ask me a question, or show me a photo of one.'
  if (HOW_ARE_YOU.test(t)) return "I'm doing well, thanks! What would you like to work on?"
  if (THANKS.test(t)) return "You're welcome! Anything else?"
  if (WHO.test(t)) return "I'm the SIMBLIP assistant, an AI tutor inside your notebook. SIMBLIP was built by Rohan Singh. Ask me anything from your course."
  if (WHAT_CAN.test(t)) return 'I can explain a topic, solve a numerical or a derivation step by step, build a simulation or circuit on your page, change what is already there, make notes, slides and flash cards, and read a photo of a question. Try "simulate a pendulum" or "explain Ohm\'s law".'
  // How the app works is not something a model knows; it would describe some other program's menus.
  if (HOW_TO.test(t)) return 'The quickest way is to ask me here: "add a graph of velocity", "set the mass to 5", "delete the note". You can also pick a tool from the bar at the bottom of the page, or a part from the panel on the left, and change its settings by selecting it. Say "run it" to start the simulation.'
  if (BYE.test(t)) return 'Bye for now, good luck with your studies!'
  if (ACK.test(t)) return 'Anything else you would like to go over?'
  return null
}
