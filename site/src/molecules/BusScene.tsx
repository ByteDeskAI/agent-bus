import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Conversation } from '../organisms/busStories';

interface Cue {
  readonly speaker: string;
  readonly text: string;
}

interface Episode {
  readonly cues: readonly Cue[];
}

interface Playback {
  dispose(): void;
}

interface Stage {
  readonly layer: HTMLElement;
  readonly anchor: HTMLElement;
  readonly episode: Episode;
  onTime(seconds: number): void;
  onFallback(): void;
}

interface MotionModule {
  readonly program: { readonly rotation: readonly [Episode, Episode, Episode] };
  cueAt(seconds: number, scene: Conversation['scene']): number;
  replyCount(seconds: number, scene: Conversation['scene']): number;
  mount(stage: Stage): Promise<Playback>;
}

type MotionLoader = () => Promise<MotionModule>;
const motionURL = '/identity/stories/motion.js';
function loadMotion(): Promise<MotionModule> {
  return import(/* @vite-ignore */ new URL(motionURL, document.baseURI).href);
}

interface SceneProps {
  readonly demoVisible?: boolean;
  readonly story: Conversation;
  readonly children: ReactNode;
  readonly load?: MotionLoader;
}

interface Receipt {
  readonly cue: Cue;
  readonly replies: number;
}

const opening: Receipt = {
  cue: { speaker: 'Pi', text: 'Codex, Claude, did the login fix pass?' },
  replies: 0,
};
const transcript =
  'Pi asks Codex and Claude if the login fix passed. Codex reports that Linux tests passed. Claude reconnects, finds the missed question and confirms the fix in Safari on a Mac. Both replies stay with Pi’s message.';

interface CaptionProps extends Receipt {
  readonly journey: boolean;
}

function Caption({ cue, replies, journey }: CaptionProps): ReactElement {
  return (
    <div className="dialogue" aria-hidden="true">
      <div className="receipt">
        <span>#release{journey && <span className="ref"> · 042</span>}</span>
        <span className="trail">
          {['Codex', 'Claude'].map((name, i) => (
            <span key={name} data-done={i < replies}>
              <b>{i < replies ? '✓' : '○'}</b>
              {name}
            </span>
          ))}
        </span>
        <span className="pending">{replies === 2 ? '2 replies' : 2 - replies + ' pending'}</span>
      </div>
      <div className="line">
        <strong data-voice={cue.speaker}>{cue.speaker}</strong>
        <span>{cue.text}</span>
      </div>
    </div>
  );
}

/** The motion clock continues independently while the demo is visible. */
export function BusScene({ story, children, demoVisible, load = loadMotion }: SceneProps): ReactElement {
  const screen = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<Receipt>(opening);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const layer = screen.current!;
    const target = anchor.current!;
    let alive = true;
    let active: Playback | undefined;
    const failed = (): void => {
      if (alive) setFallback(true);
    };
    async function begin(): Promise<void> {
      const motion = await load();
      if (!alive) return;
      const episode = motion.program.rotation[story.index];
      let previous: Receipt | undefined;
      active = await motion.mount({
        layer,
        anchor: target,
        episode,
        onFallback: failed,
        onTime(seconds) {
          if (!alive) return;
          const cue = episode.cues[motion.cueAt(seconds, story.scene)]!;
          const replies = motion.replyCount(seconds, story.scene);
          if (previous?.cue === cue && previous.replies === replies) return;
          previous = { cue, replies };
          setLine(previous);
        },
      });
      if (!alive) active.dispose();
    }
    void begin().catch(failed);
    return () => {
      alive = false;
      active?.dispose();
    };
  }, [load, story]);
  return (
    <>
      <div className="screen" ref={screen} aria-hidden="true" />
      <div className="frame" inert={demoVisible}>
        {children}
        <figure className="sequence" aria-label="One question, two replies">
          <div className="anchor" ref={anchor}>
            <img className="poster" src={'/identity/stories/' + story.poster + '.webp'} alt="" />
          </div>
          <figcaption>
            <span className={fallback ? 'fallback' : 'sr'}>{transcript}</span>
            {!fallback && <Caption {...line} journey={story.scene === 'journey'} />}
          </figcaption>
        </figure>
      </div>
    </>
  );
}
