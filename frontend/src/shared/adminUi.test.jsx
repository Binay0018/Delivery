import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EmptyState, ErrorState, SkeletonRows, Badge } from '@admin/components/ui.jsx';

describe('admin UI components', () => {
  it('EmptyState renders title and detail', () => {
    const html = renderToStaticMarkup(<EmptyState title="No drivers found" detail="Try a different tab." />);
    expect(html).toContain('No drivers found');
    expect(html).toContain('Try a different tab.');
  });

  it('ErrorState renders message and retry button', () => {
    const html = renderToStaticMarkup(<ErrorState message="Boom" onRetry={() => {}} />);
    expect(html).toContain('Could not load data');
    expect(html).toContain('Boom');
    expect(html).toContain('Retry');
  });

  it('SkeletonRows renders requested row count', () => {
    const html = renderToStaticMarkup(<table><SkeletonRows cols={3} rows={4} /></table>);
    const matches = html.match(/<tr/g) || [];
    expect(matches.length).toBe(4);
  });

  it('Badge renders label', () => {
    const html = renderToStaticMarkup(<Badge tone="success">approved</Badge>);
    expect(html).toContain('approved');
  });
});