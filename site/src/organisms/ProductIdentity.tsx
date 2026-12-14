import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Button, LinkButton } from '@helms-ai/ui';
import { BusScene } from '../molecules/BusScene';
import { conversation, type Conversation } from './busStories';
import '../styles/product-identity.css';

interface HeroProps {
  readonly tag: string;
}

type Phase = 'story' | 'loading' | 'playing' | 'complete' | 'failed';
type Cue = 0 | 1 | 2 | 3;

// All three films share a room introduction and the same two reply timings.
function captionAt(seconds: number): Cue {
  if (seconds < 11.55) return 0;
  if (seconds < 16.5) return 1;
  return seconds < 20.62 ? 2 : 3;
}

interface CaptionProps {
  readonly story: Conversation;
  readonly cue: Cue;
}

function DemoCaption({ story, cue }: CaptionProps): ReactElement {
  return (
    <div className="demo-caption" aria-hidden="true">
      {story.dialogue.map((line, index) => (
        <span key={line} data-current={cue === index}>
          <strong>{index % 2 === 0 ? 'You to Codex' : story.speaker + ' in #launch'}</strong>
          {line}
        </span>
      ))}
    </div>
  );
}

function AnimatedHero({ tag }: HeroProps): ReactElement {
  const [phase, setPhase] = useState<Phase>('story');
  const [cue, setCue] = useState<Cue>(0);
  const movie = useRef<HTMLVideoElement>(null);
  const watch = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const showing = phase === 'playing' || phase === 'complete';

  async function start(): Promise<void> {
    const film = movie.current!;
    const attempt = ++request.current;
    if (!film.src || film.error) film.src = '/identity/console/' + conversation.key + '.mp4';
    film.currentTime = 0;
    setCue(0);
    setPhase(showing ? 'playing' : 'loading');
    try {
      await film.play();
      if (attempt === request.current) setPhase('playing');
    } catch {
      if (attempt === request.current) setPhase('failed');
    }
  }

  function exit(): void {
    request.current++;
    movie.current!.pause();
    setPhase('story');
  }

  useEffect(() => {
    const film = movie.current!;
    return () => {
      request.current++;
      if (film.src) film.pause();
    };
  }, []);

  const prior = useRef<Phase>('story');
  useLayoutEffect(() => {
    if (phase === 'playing') panel.current!.focus({ preventScroll: true });
    if ((phase === 'story' && prior.current !== 'story') || phase === 'failed') {
      watch.current!.focus({ preventScroll: true });
    }
    prior.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!showing && phase !== 'loading') return;
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') exit();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [phase, showing]);

  function progress(seconds: number): void {
    setCue(captionAt(seconds));
    // The last answer finishes typing at 21.84 seconds. Hold its frame for review.
    if (phase === 'playing' && seconds >= 22) setPhase('complete');
  }

  return (
    <div className="bus-story" data-scene={conversation.scene} data-demo={showing}>
      <BusScene story={conversation} demoVisible={showing}>
        <div className="copy">
          <div className="brand">
            <img src="/identity/logo.svg" width="77" height="62" alt="" />
            Agent Bus <small>{tag}</small>
          </div>
          <h1>
            Send one message.
            <br />
            <em>Choose who replies.</em>
          </h1>
          <p>
            Bring people and agents together across tools and machines. Ask for replies, see who’s left to
            answer, and pick up the thread when you reconnect.
          </p>
          <div className="actions">
            <LinkButton href="#install" variant="primary" tone="brand" size="lg">
              Install Agent Bus <span aria-hidden="true">↓</span>
            </LinkButton>
            <Button size="lg" ref={watch} busy={phase === 'loading'} onClick={() => void start()}>
              <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16">
                <path
                  fill="currentColor"
                  d="M3 1.7a.7.7 0 0 1 1-.6l10 6.3a.7.7 0 0 1 0 1.2L4 14.9a.7.7 0 0 1-1-.6Z"
                />
              </svg>
              Watch demo
            </Button>
            <a href="/docs">
              Read docs <span aria-hidden="true">↗</span>
            </a>
          </div>
          {phase === 'failed' && <p role="status">The demo couldn’t load. Select Watch demo to try again.</p>}
        </div>
      </BusScene>
      <div
        className="bus-demo"
        ref={panel}
        role="region"
        aria-label="Agent Bus demo"
        inert={!showing}
        tabIndex={-1}
      >
        <div className="demo-film">
          <video
            ref={movie}
            width={1920}
            height={1080}
            muted
            playsInline
            preload="none"
            disablePictureInPicture
            aria-hidden="true"
            onTimeUpdate={(event) => progress(event.currentTarget.currentTime)}
            onEnded={() => progress(24)}
            onError={() => setPhase('failed')}
          />
          <span className="sr">
            {conversation.question} {conversation.reply}
          </span>
          <DemoCaption story={conversation} cue={cue} />
        </div>
        <div className="demo-actions">
          {phase === 'complete' && (
            <>
              <Button onClick={exit} variant="primary" tone="brand" size="lg">
                Exit Demo
              </Button>
              <Button onClick={() => void start()} size="lg">
                Replay Demo
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface Slots {
  readonly story: HTMLElement;
  readonly install: HTMLElement;
}

// Keep the package's installer, capabilities and their state in the original React tree.
export function ProductIdentity({ tag }: HeroProps): ReactElement | null {
  const [slots, setSlots] = useState<Slots | null>(null);
  useLayoutEffect(() => {
    const heading = document.getElementById('hero-heading');
    const band = heading?.closest('section');
    if (!band) return;
    const story = document.createElement('div');
    story.className = 'bus-mount';
    const install = document.createElement('div');
    install.className = 'bus-setup';
    band.prepend(story);
    heading!.after(install);
    setSlots({ story, install });
    return () => {
      story.remove();
      install.remove();
    };
  }, []);
  useLayoutEffect(() => {
    if (!slots || location.hash !== '#install') return;
    const target = slots.install.querySelector<HTMLElement>('#install')!;
    const frame = requestAnimationFrame(() => {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [slots]);
  if (!slots) return null;
  return (
    <>
      {createPortal(<AnimatedHero tag={tag} />, slots.story)}
      {createPortal(
        <>
          <h2 id="install" tabIndex={-1}>
            Install Agent Bus
          </h2>
          <p>Choose your harness and copy the request to get started.</p>
          <a href="#quickstart">
            Quickstart guide <span aria-hidden="true">↗</span>
          </a>
        </>,
        slots.install,
      )}
    </>
  );
}
