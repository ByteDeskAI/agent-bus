# ByteDeskAI · Agent Bus

<img align="right" width="200" alt="Pi at ByteDesk HQ" src="./pi.png">

Pass work between AI agents using local files, Slack or NATS.

[Explore this tool](https://bytedesk.ai/open-source/agent-bus) · [ByteDeskAI open source](https://bytedesk.ai/open-source)

## Client example

A sales assistant collects a quote request. A second agent needs the job details, but the rest of the conversation should stay with sales.

Pi routes the brief to a project room and returns the estimate to the requesting session. A person approves the reply.

<br clear="right">

## Work with this fork

```sh
git clone https://github.com/ByteDeskAI/agent-bus.git
cd agent-bus
```

See the [technical guide](../README.md) for prerequisites and usage. This fork keeps the upstream package names and protocol identifiers for compatibility. Published packages and hosted services referenced in the technical guide belong to their respective maintainers.

## Source and license

ByteDeskAI edition of [Helms-AI/agent-bus](https://github.com/Helms-AI/agent-bus), based on [b0f89b4a6](https://github.com/Helms-AI/agent-bus/tree/b0f89b4a6d2a8cb5a8be9c65e8ae08d069cc247c). The original [MIT license](../LICENSE) and copyright notices are preserved.

ByteDeskAI added the project presentation, character artwork and client example. ByteDeskAI branding identifies this fork.
