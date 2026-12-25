// The followed-story card at its seam: a story stored in the in-memory database, drawn as the Stories
// tab and setup draw it. Its number is the story page's number (folded copies counted once).
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';

import FollowedStoryCard from '@/components/custom/tracked-stories/FollowedStoryCard';
import { buildTimeline, foldTimeline } from '@/components/custom/tracked-stories/merge-timeline';
import database from '@/lib/database';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { initI18nEn } from '@/test/helpers';

beforeAll(initI18nEn);

const snap = (articleId: string, extra: object = {}) => ({ articleId, title: `Headline ${articleId}`, pubDateMs: Date.now(), ...extra });

async function story(snapshots: object[]) {
    const s = await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'Rotterdam port strike' });
    await database.write(async () => {
        await s.update((m) => {
            m.memberArticleIds = snapshots.map((x) => (x as { articleId: string }).articleId);
            m.memberSnapshots = snapshots as never;
        });
    });
    return s;
}

it('shows the story page\'s number, folded copies counted once, before the date', async () => {
    const snapshots = [snap('a1', { storyKey: 'k1' }), snap('a2', { storyKey: 'k1' }), snap('a3'), snap('a4')];
    const s = await story(snapshots);
    const entries = foldTimeline(buildTimeline(s.memberSnapshots), null);
    expect(entries.length).toBeLessThan(snapshots.length);
    await render(<FollowedStoryCard story={s} onRemove={jest.fn()} />);
    expect(screen.getByText(new RegExp(`^${entries.length} articles · updated `))).toBeTruthy();
});

it('one article is singular; showCount off shows none', async () => {
    const s = await story([snap('a1')]);
    await render(<FollowedStoryCard story={s} onRemove={jest.fn()} />);
    expect(screen.getByText(/^1 article · /)).toBeTruthy();
    await screen.rerender(<FollowedStoryCard story={s} showCount={false} onRemove={jest.fn()} />);
    expect(screen.queryByText(/article/)).toBeNull();
});

it('no article: no number, "Followed since", and without onPress only the remove control is a button', async () => {
    const s = await story([]);
    const onRemove = jest.fn();
    await render(<FollowedStoryCard story={s} onRemove={onRemove} />);
    expect(screen.getByText(/^Followed since /)).toBeTruthy();
    expect(screen.queryByText(/article/)).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button'));
    expect(onRemove).toHaveBeenCalledTimes(1);
});

it('folded: title on one line and remove, the full title for screen readers', async () => {
    const s = await story([snap('a1')]);
    const onRemove = jest.fn();
    await render(<FollowedStoryCard story={s} folded onRemove={onRemove} />);
    expect(screen.queryByText(/article|updated|Headline/)).toBeNull();
    expect(screen.getByText('Rotterdam port strike').props.numberOfLines).toBe(1);
    expect(screen.getByLabelText(/^Rotterdam port strike/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(`tracked-story-unfollow-${s.id}`, { includeHiddenElements: true }));
    expect(onRemove).toHaveBeenCalledTimes(1);
});

it('parses the stored members once for two renders with the same data', async () => {
    const s = await story([snap('a1'), snap('a2')]);
    const raw = s._getRaw('member_snapshots_json');
    const parse = jest.spyOn(JSON, 'parse');
    await render(<FollowedStoryCard story={s} onRemove={jest.fn()} />);
    await screen.rerender(<FollowedStoryCard story={s} onRemove={jest.fn()} />);
    expect(parse.mock.calls.filter(([text]) => text === raw)).toHaveLength(1);
    parse.mockRestore();
});
