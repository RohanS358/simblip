// Greetings, thanks and "ok"/"oh" are not questions. Sent to a small model with the page attached, they came back as a
// read-out of the page ("A battery (bat) … wire …"). They need no model at all: an instant, friendly reply. Pure.

const NORM = (s: string) => s.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim()

const GREETING = /^(hey|hi|hii+|hello|helo|yo|namaste|good (morning|afternoon|evening))( there| simblip| buddy| bro| friend)?( how are you( doing)?| how's it going| what's up| how do you do)?$/
const HOW_ARE_YOU = /^(how are you( doing)?|how's it going|what's up|sup|how do you do)$/
const THANKS = /^(thanks?( you)?( so much| a lot| very much)?|thank u|ty|cheers|great thanks|ok thanks|okay thanks)$/
const ACK = /^(ok|okay|k|kk|oh|ohh+|ah|ahh+|hmm+|mm+|um+|uh+|cool|nice|great|got it|i see|alright|right|yes|yeah|yep|no|nope|wow|oh okay|oh ok|fine)$/
const BYE = /^(bye|goodbye|see you|see ya|good night|that's all|that is all)$/

/** A canned reply for small talk, or null when the message is a real request. */
export function smallTalk(prompt: string): string | null {
  const t = NORM(prompt)
  if (!t || t.split(' ').length > 6) return null
  if (GREETING.test(t)) return /how|what's up|going/.test(t) ? "I'm doing well, thanks! What would you like to work on? Ask me a question, or show me a photo of one." : 'Hi! What would you like to work on? Ask me a question, or show me a photo of one.'
  if (HOW_ARE_YOU.test(t)) return "I'm doing well, thanks! What would you like to work on?"
  if (THANKS.test(t)) return "You're welcome! Anything else?"
  if (BYE.test(t)) return 'Bye for now, good luck with your studies!'
  if (ACK.test(t)) return 'Anything else you would like to go over?'
  return null
}
