# Mera News

![Four screens of the Mera News app: your facts, one article with the reason it was picked and a link to the publisher, followed stories, and the list of app languages](assets/app-screens.png)

**An open source news app for iPhone and Android that picks the headlines that matter to your life.**

You tell it a few facts, such as where you live, what you do or where your family is. Mera News turns them into topics, looks through the news that publishers put in their RSS feeds, and picks the stories that touch your life, each with a short reason written by AI. You see the headline, in your own language where translation is available, and open the article on the publisher's site. Mera News never summarises an article. You can also follow a story, see top headlines by country, look for published fact checks, and ask Mera, the assistant in the app.

[![App Store](https://img.shields.io/badge/App%20Store-Download-0D96F6?logo=apple&logoColor=white)](https://apps.apple.com/app/mera-news/id6754119677)
[![Google Play](https://img.shields.io/badge/Google%20Play-Download-414141?logo=googleplay&logoColor=white)](https://play.google.com/store/apps/details?id=com.mera.news)

This repository is the app. To run Mera News on your own computer instead, start with [mera-news-pod](https://github.com/Mera-News/mera-news-pod).

## How your profile is protected

- Your facts, places, saved articles and reading history are kept on your phone. A backup to iCloud or Google Drive is optional and encrypted.
- To fetch news, the app sends topic phrases such as "Amsterdam housing market", and the words you search for. Mera Labs' server sees your account and those topics together while it answers. No stored record links an account to a topic.
- AI work runs in a private cloud by default. What it needs, your facts included, is encrypted on your phone for a model in a trusted execution environment, and passes through Mera Labs' servers still encrypted.
- You can move the AI work to your phone under Settings, then Mera Protocol. This is in beta and needs a recent phone.
- Web search in chat and fact checks are not end-to-end encrypted.
- You sign in with the phone itself. There is no email or password. The server keeps your sign-in, plan, daily usage and device settings.

[The detail and the known gaps](docs/architecture.md).

## What is public and what is private

All of Mera News's public code is open source under AGPL-3.0: this app, [the logic behind it](https://github.com/Mera-News/mera-news-client), [the browser inside it](https://github.com/Mera-News/mera-news-browser), [the news server](https://github.com/Mera-News/mera-news-data-server), [the story grouping program](https://github.com/Mera-News/mera-news-clustering), [the AI gateway](https://github.com/Mera-News/mera-inference-gateway) and [the version you run yourself](https://github.com/Mera-News/mera-news-pod).

**Private:** accounts and sign-in, billing, notifications, the app's own API and the admin board.

You can read the public code and run it yourself. Source code alone cannot show which code Mera Labs' servers run.

## Build it yourself

You need Node.js 24.3 or newer, and Xcode or Android Studio.

```bash
git clone https://github.com/Mera-News/mera-app
cd mera-app
npm install
cp .env.example .env
```

A build of your own needs its own sign-in server and API, because those are private and are not part of this repository. Android builds also need your own Firebase `google-services.json`. [Building the app](docs/build.md) has the full list, and what to rename before you publish a fork.

## Where this fits

- **Use or improve the app:** you are in the right repository.
- **Run it yourself:** [mera-news-pod](https://github.com/Mera-News/mera-news-pod) runs Mera News on your own computer, for one person. The app cannot connect to a pod today.
- **Parts of the app:** [its logic](https://github.com/Mera-News/mera-news-client), [the in-app browser](https://github.com/Mera-News/mera-news-browser), [the news server](https://github.com/Mera-News/mera-news-data-server) that reads publishers' RSS feeds, and [the gateway](https://github.com/Mera-News/mera-inference-gateway) that relays encrypted AI requests.

## Contributing

Bug reports and ideas are welcome. [Open an issue](https://github.com/Mera-News/mera-app/issues). The app takes no outside pull requests today; see [CONTRIBUTING.md](CONTRIBUTING.md). Its logic is in [mera-news-client](https://github.com/Mera-News/mera-news-client), which does take them.

- Questions and discussion: [GitHub Discussions](https://github.com/Mera-News/.github/discussions)
- Readers: [r/MeraNews](https://www.reddit.com/r/MeraNews/)
- Anything else: contact@mera.news

## Security

Please do not open a public issue for a security problem. Email contact@mera.news. See [SECURITY.md](SECURITY.md).

Follow Mera News on [LinkedIn](https://www.linkedin.com/company/mera-labs-b-v/), [Instagram](https://www.instagram.com/mera_news_nl), [X](https://x.com/meranewsnl), [YouTube](https://www.youtube.com/@MeraLabsBV) and [Reddit](https://www.reddit.com/r/MeraNews/). It is made by [Abhijeet Chakraborty](https://www.linkedin.com/in/abhijeet1403/) in Amsterdam.

## Licence and name

Copyright © 2025-2026 Mera Labs B.V. (KVK 42077437).

This code is open source under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only). You may run it, change it, share it and sell it. If you pass it on, or let people use a changed version over a network, you must offer them the source code under the same licence. This summary is not the licence.

[LICENSE-EXCEPTIONS.md](LICENSE-EXCEPTIONS.md) adds permissions for closed platform components and Mera News Pod plugins. To use the code without sharing your own, see [COMMERCIAL.md](COMMERCIAL.md).

The licence does not cover names or logos. "Mera News" is filed as an EU trademark and is not registered. A published fork or modified build needs its own name and logo. See [TRADEMARK.md](TRADEMARK.md).
