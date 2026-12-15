import { describe, expect, it } from 'vitest';
import { faqJsonLd, serializeJsonLd, softwareJsonLd, websiteJsonLd } from './seo';

const URL = 'https://example.com';

describe('websiteJsonLd', () => {
  it('links the site to its publisher by id', () => {
    const graph = websiteJsonLd(URL)['@graph'] as Array<Record<string, unknown>>;
    expect(graph.map((node) => node['@type'])).toEqual(['WebSite', 'Organization']);
    expect(graph[0]?.publisher).toEqual({ '@id': `${URL}/#organization` });
  });
});

describe('softwareJsonLd', () => {
  it('describes a free application and claims no ratings', () => {
    const data = softwareJsonLd(URL);
    expect(data['@type']).toBe('SoftwareApplication');
    expect(data.offers).toMatchObject({ price: '0' });
    expect(data).not.toHaveProperty('aggregateRating');
  });
});

describe('faqJsonLd', () => {
  it('maps every item to a question and answer', () => {
    const data = faqJsonLd([{ question: 'Q1?', answer: 'A1.' }]);
    expect(data.mainEntity).toEqual([
      { '@type': 'Question', name: 'Q1?', acceptedAnswer: { '@type': 'Answer', text: 'A1.' } }
    ]);
  });

  it('handles an empty list', () => {
    expect(faqJsonLd([]).mainEntity).toEqual([]);
  });
});

describe('serializeJsonLd', () => {
  it('escapes angle brackets so a value cannot close the script tag', () => {
    const out = serializeJsonLd({ text: '</script><b>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out)).toEqual({ text: '</script><b>' });
  });
});
