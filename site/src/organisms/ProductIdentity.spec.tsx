import { StrictMode, type ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductIdentity } from './ProductIdentity';
import { conversation } from './busStories';

function home(): ReactElement {
  return (
    <StrictMode>
      <section aria-labelledby="hero-heading">
        <div>
          <h1 id="hero-heading">Agent Bus</h1>
          <input aria-label="Installer" defaultValue="Test" />
        </div>
      </section>
      <ProductIdentity tag="v1.2.3" />
    </StrictMode>
  );
}

const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const current = (): string | null =>
  document.querySelector('.demo-caption [data-current="true"]')!.textContent;
function seek(film: HTMLVideoElement, currentTime: number): void {
  fireEvent.timeUpdate(film, { target: { currentTime } });
}

describe('the full-width Agent Bus story', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('leaves layouts without the template hero alone', () => {
    const { container } = render(<ProductIdentity tag="v1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps the moving scene behind the chosen film and holds the final answer for replay or exit', async () => {
    const { container, unmount } = render(home());
    const world = container.querySelector('.screen');
    const watch = button('Watch demo');
    const film = container.querySelector('video')!;
    const demo = container.querySelector('.bus-demo');
    expect(world).toBeInTheDocument();
    expect(container.querySelectorAll('.bus-mount')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Install Agent Bus' })).toHaveAttribute('href', '#install');
    expect(screen.getByRole('link', { name: 'Read docs' })).toHaveAttribute('href', '/docs');
    expect(film).not.toHaveAttribute('src');
    expect(film.controls || film.autoplay || film.loop).toBe(false);
    expect(film.muted && film.playsInline).toBe(true);
    expect(film.play).not.toHaveBeenCalled();
    expect(demo).toHaveAttribute('inert');
    fireEvent.change(screen.getByLabelText('Installer'), { target: { value: 'Saved state' } });
    await act(async () => {
      fireEvent.click(watch);
    });
    expect(film.play).toHaveBeenCalledOnce();
    const src = '/identity/console/' + conversation.key + '.mp4';
    expect(film).toHaveAttribute('src', src);
    expect(demo).toHaveFocus();
    expect(demo).not.toHaveAttribute('inert');
    fireEvent.keyDown(window, { key: 'Enter' });
    for (const [time, index] of [
      [0, 0],
      [11.55, 1],
      [16.5, 2],
      [20.62, 3],
      [21.99, 3],
    ] as const) {
      seek(film, time);
      expect(current()).toContain(conversation.dialogue[index]);
      expect(screen.queryByRole('button', { name: 'Exit Demo' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Replay Demo' })).toBeNull();
    }
    seek(film, 22);
    expect(button('Exit Demo')).toBeVisible();
    fireEvent.ended(film);
    expect(current()).toContain(conversation.dialogue[3]);
    expect(film.play).toHaveBeenCalledOnce();
    await act(async () => {
      fireEvent.click(button('Replay Demo'));
    });
    expect(film.currentTime).toBe(0);
    expect(current()).toContain(conversation.dialogue[0]);
    expect(film).toHaveAttribute('src', src);
    expect(film.play).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Exit Demo' })).toBeNull();
    fireEvent.ended(film);
    fireEvent.click(button('Exit Demo'));
    expect(film.pause).toHaveBeenCalledOnce();
    expect(watch).toHaveFocus();
    expect(demo).toHaveAttribute('inert');
    expect(container.querySelector('.screen')).toBe(world);
    expect(screen.getByLabelText('Installer')).toHaveValue('Saved state');
    unmount();
    expect(film.pause).toHaveBeenCalledTimes(2);
  });

  it('lets Escape return to the same story before the final answer', async () => {
    const { container } = render(home());
    const watch = button('Watch demo');
    await act(async () => {
      fireEvent.click(watch);
    });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(container.querySelector('.bus-demo')).toHaveAttribute('inert');
    expect(watch).toHaveFocus();
  });

  it.each(['resolve', 'reject'])(
    'ignores a late play %s after the request was cancelled',
    async (outcome) => {
      let settle!: () => void;
      vi.mocked(HTMLMediaElement.prototype.play).mockImplementationOnce(
        () =>
          new Promise<void>((resolve, reject) => {
            settle = outcome === 'resolve' ? resolve : () => reject(new Error('Cancelled'));
          }),
      );
      const { container } = render(home());
      fireEvent.click(button('Watch demo'));
      expect(button('Watch demo')).toBeDisabled();
      fireEvent.keyDown(window, { key: 'Escape' });
      await act(async () => settle());
      expect(screen.queryByRole('status')).toBeNull();
      expect(container.querySelector('.bus-demo')).toHaveAttribute('inert');
      expect(button('Watch demo')).toBeEnabled();
    },
  );

  it('keeps the character scene usable on playback failure and allows a retry', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(new Error('Unavailable'));
    const { container } = render(home());
    const watch = button('Watch demo');
    await act(async () => {
      fireEvent.click(watch);
    });
    expect(screen.getByRole('status')).toHaveTextContent('try again');
    expect(watch).toHaveFocus();
    const film = container.querySelector('video')!;
    Object.defineProperty(film, 'error', { value: { code: 3 }, configurable: true });
    await act(async () => {
      fireEvent.click(watch);
    });
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.error(film);
    expect(screen.getByRole('status')).toHaveTextContent('try again');
    expect(container.querySelector('.screen')).toBeInTheDocument();
  });

  it('places the installer below the header on a direct fragment link', async () => {
    const prior = window.location.href;
    try {
      window.history.replaceState(null, '', '/#install');
      render(home());
      const install = screen.getByRole('heading', { name: 'Install Agent Bus' });
      const scroll = vi.fn();
      install.scrollIntoView = scroll;
      await waitFor(() => expect(scroll).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' }));
      expect(install).toHaveFocus();
    } finally {
      window.history.replaceState(null, '', prior);
    }
  });
});
