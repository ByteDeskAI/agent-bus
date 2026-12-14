export interface Conversation {
  readonly scene: 'city' | 'map' | 'journey';
  readonly poster: 'a' | 'c' | 'd';
  readonly index: 0 | 1 | 2;
  readonly key: 'a' | 'b' | 'c';
  readonly question: string;
  readonly reply: string;
  readonly speaker: string;
  readonly dialogue: readonly [request: string, response: string, followUp: string, result: string];
}

const conversations = [
  {
    key: 'a',
    scene: 'city',
    poster: 'a',
    index: 0,
    question: 'Did the mobile tests pass?',
    reply: 'QA reports all 48 tests passed on iOS and Android. The Safari menu opens on the first tap.',
    speaker: 'QA',
    dialogue: [
      'Ask @qa in #launch if the mobile tests passed.',
      'All 48 tests passed on iOS and Android.',
      'Ask them how the menu worked in Safari.',
      'The menu opens on the first tap. Safari passed too.',
    ],
  },
  {
    key: 'b',
    scene: 'map',
    poster: 'c',
    index: 1,
    question: 'Which revision is running in the preview?',
    reply: 'The build agent shares the preview link and confirms revision 6c412de includes the tax fix.',
    speaker: 'Build',
    dialogue: [
      'Ask @build in #launch for the preview link.',
      'Open preview.example/87 to try the new cart.',
      'Can you check which revision is running there?',
      'It’s revision 6c412de. That includes the tax fix.',
    ],
  },
  {
    key: 'c',
    scene: 'journey',
    poster: 'd',
    index: 2,
    question: 'Which layout should we ship?',
    reply: 'Leo asks for the compact layout on smaller screens and the wide layout above 960 pixels.',
    speaker: 'Leo',
    dialogue: [
      'Ask Leo in #launch which layout we should ship.',
      'Use the compact layout. It fits on smaller screens.',
      'Ask Leo if we should keep the wide layout on desktop.',
      'Yes, keep it above 960 pixels. Use compact below that.',
    ],
  },
] as const satisfies readonly [Conversation, Conversation, Conversation];

export function chooseConversation(sample: number): Conversation {
  return conversations[sample < 1 / 3 ? 0 : sample < 2 / 3 ? 1 : 2];
}

function initialConversation(): Conversation {
  if (import.meta.env.DEV) {
    const story = new URLSearchParams(window.location.search).get('story');
    if (story === 'city') return conversations[0];
    if (story === 'map') return conversations[1];
    if (story === 'journey') return conversations[2];
  }
  return chooseConversation(Math.random());
}

// Keep the same conversation through Strict Mode, theme changes and trips to the docs.
export const conversation = initialConversation();
