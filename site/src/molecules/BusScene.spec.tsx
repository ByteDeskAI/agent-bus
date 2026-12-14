import { Profiler, StrictMode, type ComponentProps, type ProfilerOnRenderCallback } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { BusScene } from './BusScene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chooseConversation } from '../organisms/busStories';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('Agent Bus story selection', () => {
  it('assigns each third of the draw to one scene and pairs the correct poster and film', () => {
    expect(chooseConversation(0)).toMatchObject({
      scene: 'city',
      index: 0,
      poster: 'a',
      key: 'a',
      speaker: 'QA',
    });
    expect(chooseConversation(1 / 3)).toMatchObject({
      scene: 'map',
      index: 1,
      poster: 'c',
      key: 'b',
      speaker: 'Build',
    });
    expect(chooseConversation(2 / 3)).toMatchObject({
      scene: 'journey',
      index: 2,
      poster: 'd',
      key: 'c',
      speaker: 'Leo',
    });
    expect(chooseConversation(1 / 3 - Number.EPSILON)).toBe(chooseConversation(0));
    expect(chooseConversation(2 / 3 - Number.EPSILON)).toBe(chooseConversation(1 / 3));
    expect(chooseConversation(1 - Number.EPSILON)).toBe(chooseConversation(2 / 3));
  });

  it.each(['city', 'map', 'journey'])('opens the requested %s scene in development', async (scene) => {
    vi.resetModules();
    vi.stubEnv('DEV', true);
    window.history.replaceState(null, '', '/?story=' + scene);
    const draw = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const { conversation } = await import('../organisms/busStories');
    expect(conversation.scene).toBe(scene);
    expect(draw).not.toHaveBeenCalled();
  });

  it.each([
    { dev: true, url: '/?story=cutaway', sample: 0.6, scene: 'map' },
    { dev: false, url: '/?story=city', sample: 0.9, scene: 'journey' },
    { dev: false, url: '/', sample: 0.1, scene: 'city' },
  ])('draws once for $url with development set to $dev', async ({ dev, url, sample, scene }) => {
    vi.resetModules();
    vi.stubEnv('DEV', dev);
    window.history.replaceState(null, '', url);
    const draw = vi.spyOn(Math, 'random').mockReturnValue(sample);
    const { conversation } = await import('../organisms/busStories');
    expect(conversation.scene).toBe(scene);
    window.history.replaceState(null, '', '/docs');
    const afterNavigation = await import('../organisms/busStories');
    expect(afterNavigation.conversation).toBe(conversation);
    expect(draw).toHaveBeenCalledOnce();
  });
});

type Loader = NonNullable<ComponentProps<typeof BusScene>['load']>;
type Motion = Awaited<ReturnType<Loader>>;
type Stage = Parameters<Motion['mount']>[0];
type Playback = Awaited<ReturnType<Motion['mount']>>;

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let complete: ((value: T) => void) | undefined;
  const promise = new Promise<T>((resolve) => {
    complete = resolve;
  });
  if (!complete) throw new Error('Missing promise resolver');
  return { promise, resolve: complete };
}

function animation(mount: Motion['mount']): Motion {
  // Codex's first receipt arrives while his line is still visible.
  return {
    program: {
      rotation: [
        { cues: [{ speaker: 'Pi', text: 'City ride' }] },
        { cues: [{ speaker: 'Pi', text: 'Transit map' }] },
        {
          cues: [
            { speaker: 'Codex', text: 'Linux passed.' },
            { speaker: 'Claude', text: 'Safari passed on my Mac.' },
          ],
        },
      ],
    },
    cueAt: (time) => (time < 3 ? 0 : 1),
    replyCount: (time) => (time < 2 ? 0 : time < 4 ? 1 : 2),
    mount,
  };
}

const journey = chooseConversation(0.9);
const transcript = /Pi asks Codex and Claude if the login fix passed/;

describe('BusScene', () => {
  it('mounts one active scene in Strict Mode and updates the dialogue only at cue or receipt changes', async () => {
    const dispose = vi.fn<Playback['dispose']>();
    const mount = vi.fn<Motion['mount']>().mockResolvedValue({ dispose });
    const motion = animation(mount);
    const cue = vi.spyOn(motion, 'cueAt');
    const renders = vi.fn<ProfilerOnRenderCallback>();
    const { container, unmount } = render(
      <StrictMode>
        <Profiler id="scene" onRender={renders}>
          <BusScene story={journey} load={async () => motion}>
            <h1>Agent Bus</h1>
          </BusScene>
        </Profiler>
      </StrictMode>,
    );
    await act(async () => {});
    expect(mount).toHaveBeenCalledOnce();
    const stage = mount.mock.calls[0]?.[0];
    if (!stage) throw new Error('Missing active scene');
    expect(stage.episode).toBe(motion.program.rotation[2]);
    expect(stage.layer).toHaveAttribute('aria-hidden', 'true');
    expect(stage.anchor.querySelector('img')).toHaveAttribute('src', '/identity/stories/d.webp');
    const figure = screen.getByRole('figure', { name: 'One question, two replies' });
    expect(figure).toContainElement(stage.anchor);
    expect(screen.getByRole('heading')).toHaveTextContent('Agent Bus');
    expect(screen.getByText(transcript)).toHaveClass('sr');
    expect(screen.getByText('Codex, Claude, did the login fix pass?')).toBeInTheDocument();
    expect(figure).toHaveTextContent('#release · 042');
    expect(figure).toHaveTextContent('2 pending');

    act(() => stage.onTime(1));
    expect(cue).toHaveBeenCalledWith(1, 'journey');
    expect(screen.getByText('Linux passed.')).toBeInTheDocument();
    const count = renders.mock.calls.length;
    act(() => stage.onTime(1.1));
    expect(renders).toHaveBeenCalledTimes(count);
    act(() => stage.onTime(2));
    expect(figure).toHaveTextContent('1 pending');
    expect(container.querySelector('[data-done="true"]')).toHaveTextContent('Codex');
    expect(container.querySelector('[data-done="false"]')).toHaveTextContent('Claude');
    act(() => stage.onTime(3));
    expect(figure).toHaveTextContent('Safari passed on my Mac.');
    expect(figure).toHaveTextContent('1 pending');
    act(() => stage.onTime(4));
    expect(container.querySelectorAll('[data-done="true"]')).toHaveLength(2);
    expect(figure).toHaveTextContent('2 replies');
    act(() => stage.onTime(0));
    expect(figure).toHaveTextContent('2 pending');

    expect(dispose).not.toHaveBeenCalled();
    unmount();
    expect(dispose).toHaveBeenCalledOnce();
    cue.mockClear();
    stage.onTime(4);
    stage.onFallback();
    expect(cue).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the transit poster and exposes the full transcript if the renderer is lost', async () => {
    const mount = vi.fn<Motion['mount']>().mockResolvedValue({ dispose: vi.fn() });
    const motion = animation(mount);
    const { container } = render(
      <BusScene story={chooseConversation(0.5)} load={async () => motion}>
        Installer
      </BusScene>,
    );
    await act(async () => {});
    const stage: Stage | undefined = mount.mock.calls[0]?.[0];
    if (!stage) throw new Error('Missing map stage');
    expect(stage.episode).toBe(motion.program.rotation[1]);
    expect(container.querySelector('.ref')).toBeNull();
    act(() => stage.onTime(0));
    expect(screen.getByText('Transit map')).toBeInTheDocument();
    act(() => stage.onFallback());
    expect(screen.getByText(transcript)).toHaveClass('fallback');
    expect(screen.queryByText('Transit map')).toBeNull();
    expect(container.querySelector('img')).toHaveAttribute('src', '/identity/stories/c.webp');
    expect(screen.getByText('Installer')).toBeInTheDocument();
  });

  it('leaves the city poster readable when both GPU backends reject initialization', async () => {
    const motion = animation(async () => {
      throw new Error('No renderer available');
    });
    render(
      <BusScene story={chooseConversation(0)} load={async () => motion}>
        Install
      </BusScene>,
    );
    await act(async () => {});
    expect(screen.getByText(transcript)).toHaveClass('fallback');
    expect(screen.getByRole('figure').querySelector('img')).toHaveAttribute(
      'src',
      '/identity/stories/a.webp',
    );
    expect(screen.queryByText('2 pending')).toBeNull();
  });

  it('uses the transcript when an opaque document cannot resolve the default motion URL', async () => {
    vi.spyOn(document, 'baseURI', 'get').mockReturnValue('about:blank');
    render(<BusScene story={journey}>Install</BusScene>);
    await act(async () => {});
    expect(screen.getByText(transcript)).toHaveClass('fallback');
  });

  it('never mounts an obsolete scene when its module finishes loading after navigation', async () => {
    const late = deferred<Motion>();
    const mount = vi.fn<Motion['mount']>();
    const { unmount } = render(
      <BusScene story={journey} load={() => late.promise}>
        Install
      </BusScene>,
    );
    unmount();
    await act(async () => {
      late.resolve(animation(mount));
    });
    expect(mount).not.toHaveBeenCalled();
  });

  it('disposes a renderer that initializes after navigation and ignores its callbacks', async () => {
    const late = deferred<Playback>();
    const dispose = vi.fn<Playback['dispose']>();
    const mount = vi.fn<Motion['mount']>().mockReturnValue(late.promise);
    const motion = animation(mount);
    const { unmount } = render(
      <BusScene story={journey} load={async () => motion}>
        Install
      </BusScene>,
    );
    await act(async () => {});
    expect(mount).toHaveBeenCalledOnce();
    unmount();
    expect(dispose).not.toHaveBeenCalled();
    await act(async () => {
      late.resolve({ dispose });
    });
    expect(dispose).toHaveBeenCalledOnce();
  });
});
