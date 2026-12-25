import { router, type Href } from 'expo-router';

/** Opens a fact's page inside the For you stack, on Articles. */
export function openFactPage(fact: { readonly id: string; readonly statement: string }): void {
    router.push({
        pathname: '/logged-in/app_container/feed/interest',
        params: { factId: fact.id, statement: fact.statement },
    } as Href);
}
