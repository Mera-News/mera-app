// The Sources screen's tagged list (`buildTaggedSources`): preferences and subscriptions are written by the real
// services onto the in-memory DB and read back the way `useAdjustedSources` reads them, then merged.
import { buildTaggedSources } from '@/components/custom/publication-preferences/use-adjusted-sources';
import { getActive as activePreferences, upsertPreference, upsertScopePreference } from '@/lib/database/services/publication-preference-service';
import { getActive as activeSubscriptions, upsertSubscription } from '@/lib/database/services/user-publication-subscription-service';

const subscribe = (publisherId: string, publisherName: string, sourceNames: string[]) =>
    upsertSubscription({ publisherId, publisherName, countryCode: 'IND', sourceNames });

describe('buildTaggedSources', () => {
    it('merges a subscription into its publication by source name, keeps the rest apart, scopes last', async () => {
        await upsertPreference({ publicationName: 'Zeta Daily', weight: 0.5 });
        await upsertPreference({ publicationName: 'Beta Times', weight: -1 });
        await upsertScopePreference({ scopeKind: 'country', scopeValue: 'IND', label: 'India', weight: 0.5 });
        await subscribe('p1', 'Zeta Media', ['zeta  daily']);
        await subscribe('p2', 'Alpha News', ['Alpha News']);

        const { publications, scopes } = buildTaggedSources(await activePreferences(), await activeSubscriptions());

        expect(publications.map((p) => [p.displayName, p.kind, p.subscribed, p.publisherId])).toEqual([
            ['Alpha News', null, true, 'p2'],
            ['Beta Times', 'mute', false, null],
            ['Zeta Media', 'boost', true, 'p1'],
        ]);
        expect(scopes.map((s) => s.pref.publicationName)).toEqual(['India']);
    });

    it('does not list a stored Fewer unless subscribed, and then it carries no kind', async () => {
        await upsertPreference({ publicationName: 'Old Fewer', weight: -0.5 });
        await upsertPreference({ publicationName: 'Fewer And Subscribed', weight: -0.5 });
        await upsertScopePreference({ scopeKind: 'country', scopeValue: 'IND', label: 'India', weight: -0.5 });
        await subscribe('p3', 'Fewer And Subscribed', ['Fewer And Subscribed']);

        const { publications, scopes } = buildTaggedSources(await activePreferences(), await activeSubscriptions());

        expect(publications.map((p) => [p.displayName, p.kind, p.subscribed])).toEqual([['Fewer And Subscribed', null, true]]);
        expect(scopes).toEqual([]);
        expect(await activePreferences()).toHaveLength(3);
    });

    it('a subscribed publication carries every source name, not only the ones its preference was stored under', async () => {
        // Chat stored the preference under one source name; the subscription knows all three.
        await upsertPreference({ publicationName: 'Spiegel Online', weight: 0.5 });
        await subscribe('p-spiegel', 'Der Spiegel', ['Spiegel Online', 'DER SPIEGEL', 'Spiegel International']);

        const { publications } = buildTaggedSources(await activePreferences(), await activeSubscriptions());

        expect(publications).toHaveLength(1);
        // Names match case-blind (the subscription stores them lowercased).
        expect(publications[0].names.map((n) => n.toLowerCase()).sort()).toEqual(['der spiegel', 'spiegel international', 'spiegel online']);
    });
});
