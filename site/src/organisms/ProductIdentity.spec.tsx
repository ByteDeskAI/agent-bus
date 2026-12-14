import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProductIdentity } from './ProductIdentity';

describe('Product identity', () => {
  it('waits for the hero, preserves the Agent Bus artwork and removes it on unmount', async () => {
    const { container, rerender, unmount } = render(
      <ProductIdentity slug="agent-bus" description="The five passengers ride together." />,
    );
    expect(container).toBeEmptyDOMElement();
    const main = document.createElement('main');
    main.id = 'main-content';
    container.append(main);
    rerender(<ProductIdentity key="active" slug="agent-bus" description="The five passengers ride together." />);
    const section = document.createElement('section');
    section.setAttribute('aria-labelledby', 'hero-heading');
    const explorer = document.createElement('section');
    explorer.setAttribute('aria-label', 'Explore capabilities');
    section.append(explorer);
    main.append(section);
    const image = await screen.findByAltText('The five passengers ride together.');
    expect(image).toHaveAttribute('src', '/identity/agent-bus.webp');
    expect(image.parentElement).toHaveAttribute('data-product', 'agent-bus');
    expect(main.querySelector('video')).toBeNull();
    main.append(document.createElement('aside'));
    await waitFor(() => expect(main.querySelectorAll('helms-product-hero')).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Capabilities' }));
    expect(image).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Product demo' }));
    expect(image).toBeVisible();
    unmount();
    expect(main.querySelector('.identity-host')).toBeNull();
  });

  it('recognizes the provider diagram when the shared template uses a figure', () => {
    render(<>
      <main id="main-content"><section className="spi-hero"><figure className="flow" /></section></main>
      <ProductIdentity slug="sample" description="An example" />
    </>);
    expect(screen.getByRole('button', { name: 'Provider diagram' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('preserves the original view and remounts once after visiting documentation', async () => {
    function page(home: boolean): React.JSX.Element {
      return <>
        <main id="main-content">
          {home ? <section aria-labelledby="hero-heading"><section aria-label="Explore capabilities">
            <input aria-label="Example" defaultValue="Example" />
          </section></section> : <article>Documentation</article>}
        </main>
        <ProductIdentity slug="sample" description="An interactive example" />
      </>;
    }
    const { rerender, container } = render(page(true));
    const example = screen.getByLabelText('Example');
    fireEvent.change(example, { target: { value: 'Saved state' } });
    fireEvent.click(screen.getByRole('button', { name: 'Capabilities' }));
    expect(screen.getByRole('button', { name: 'Product demo' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Example')).toHaveValue('Saved state');
    const originalHost = container.querySelector('.identity-host');
    expect(originalHost).toContainElement(screen.getByRole('button', { name: 'Product demo' }));
    rerender(page(false));
    expect(container.querySelector('helms-product-hero')).toBeNull();
    await waitFor(() => expect(originalHost).toBeEmptyDOMElement());
    rerender(page(true));
    await waitFor(() => expect(container.querySelectorAll('helms-product-hero')).toHaveLength(1));
  });
});
