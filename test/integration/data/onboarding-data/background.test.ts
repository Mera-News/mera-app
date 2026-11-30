// Meet Mera's background work: the persona load feed-sync needs, its retry on reconnect, and a sync
// asked for before the persona exists running once it lands. The user store and network store are
// real; the persona fetch (a server call) and the scheduler trigger are faked at their edge.
import type { UserPersona } from '@/lib/generated/graphql-types';
import {
    __resetOnboardingBackgroundForTests,
    kickOnboardingFeedSync,
    startOnboardingBackgroundWork,
} from '@/lib/onboarding-data/background';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useUserStore } from '@/lib/stores/user-store';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

const persona = { _id: 'persona-1' } as UserPersona;
const flush = async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

let trigger: jest.SpyInstance;
let fetchPersona: jest.SpyInstance;
let answer: UserPersona | null;
beforeEach(() => {
    quietLogger();
    __resetOnboardingBackgroundForTests();
    useUserStore.setState({ userPersona: null });
    useNetworkStore.setState({ isConnected: true });
    answer = persona;
    trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('started' as never);
    fetchPersona = jest.spyOn(useUserStore.getState(), 'fetchUserPersona').mockImplementation(async () => {
        if (answer) useUserStore.setState({ userPersona: answer });
        return answer;
    });
});
afterEach(async () => {
    __resetOnboardingBackgroundForTests();
    await settleWrites();
    jest.restoreAllMocks();
});

it('loads the persona once, and a sync asked for first runs as soon as it lands', async () => {
    kickOnboardingFeedSync(); // before Meet Mera named the owner: owed
    startOnboardingBackgroundWork('user-1');
    startOnboardingBackgroundWork('user-1');
    await flush();
    expect(fetchPersona).toHaveBeenCalledTimes(1);
    expect(fetchPersona).toHaveBeenCalledWith('user-1');
    expect(trigger).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveBeenCalledWith('feed-sync', undefined, { bypassDebounce: true });

    kickOnboardingFeedSync(); // persona present: at once
    expect(trigger).toHaveBeenCalledTimes(2);
    expect(fetchPersona).toHaveBeenCalledTimes(1);
});

it('tries again when the network comes back, and the owed sync runs then', async () => {
    answer = null;
    startOnboardingBackgroundWork('user-1');
    kickOnboardingFeedSync();
    await flush();
    expect(trigger).not.toHaveBeenCalled();

    useNetworkStore.setState({ isConnected: false });
    answer = persona;
    useNetworkStore.setState({ isConnected: true });
    await flush();
    expect(fetchPersona).toHaveBeenCalledTimes(2); // start (the kick joined it), then the reconnect
    expect(trigger).toHaveBeenCalledTimes(1);

    // Loaded: a later reconnect fetches nothing more.
    useNetworkStore.setState({ isConnected: false });
    useNetworkStore.setState({ isConnected: true });
    await flush();
    expect(fetchPersona).toHaveBeenCalledTimes(2);
});
