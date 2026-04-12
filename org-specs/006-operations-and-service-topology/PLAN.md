---
status: draft
last_updated: 2026-04-12
---

# 006 Operations And Service Topology Plan

## Current status

The infrastructure direction is conceptually clear, but the repository did not yet contain a formal operations contract for DevOps planning.

This spec freezes the intended environment model and service topology before infrastructure implementation starts spreading across products.

## Implementation slices

### Slice 1: freeze the environment model

- define local offline, shared integration, preview, staging, and production modes
- define which workflows belong in each mode
- define which modes require hosted dependencies

### Slice 2: freeze the service topology

- define registry and builder as stateless services
- define Neon, Zitadel, Attic, and R2 as infrastructure dependencies
- define the public versus internal network boundaries

### Slice 3: freeze DevOps requirements

- define secrets, migrations, observability, backups, and deployment needs
- define the preview-environment strategy
- define the non-goals that keep the operational system small

### Slice 4: align engineering docs

- create an engineering operations architecture document
- align the top-level architecture doc with the new ops contract
- document the intended managed-services-first path explicitly

## Validation approach

- spec review against the currently chosen stack
- engineering-doc review for deployment clarity
- future implementation review against these topology and environment boundaries

## Open questions

- when the first shared integration environment should be brought online relative to `firebreak publish`
- whether staging should use its own Attic instance or isolated namespaces within one deployment first
- when self-hosted Zitadel would become justified, if ever
