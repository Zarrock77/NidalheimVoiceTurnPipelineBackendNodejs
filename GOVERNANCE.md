# Governance

This page says who decides what, how a contribution gets in, and what happens next.

## Who decides

- **Maintainer:** [@Zarrock77](https://github.com/Zarrock77). This is a student project with a single
  maintainer; there is no committee.
- **A contribution is accepted** when the maintainer approves the pull request and the required checks pass.
  Nobody merges their own change without a review comment from someone else when another reviewer is
  available.
- **A disagreement** is settled in the issue or pull request, in writing. If it is not resolved by
  discussion, the maintainer decides and writes the reason there, so it can be read later.
- **A change is declined** with a reason, never silently. A declined proposal can be reopened with new
  information.

## How a release is cut

- A release is a GitHub release with a tag `vX.Y.Z` whose version matches `version` in `package.json`.
  The npm publication workflow checks that match; an existing npm version cannot be overwritten.
- A release is worth cutting when a user-visible change has been merged on `dev` (a feature or a fix).
  It reaches `main` through a temporary release branch merged with a merge commit (see CONTRIBUTING.md).
  The maintainer decides when.
- The package is `0.x`: a change that breaks the public API bumps the minor version and is listed under `Changed` in the CHANGELOG.

## Staying compatible with the other half

This repository and [NidalheimVoiceTurnPipelinePluginUE5](https://github.com/Zarrock77/NidalheimVoiceTurnPipelinePluginUE5) implement the two ends of the same wire protocol. A change
to the protocol has to be compatible with the other repository, or be announced and made in both. This is
why protocol changes are discussed in an issue before any code is written.

## What happens after the EIP

This project was started as an Epitech EIP, a time-limited student project that ends in February 2027.

**Status after that: maintained, with a limited scope, until 31 August 2027**, by
[@Zarrock77](https://github.com/Zarrock77), on a best-effort basis and without a guaranteed response time.

- **Covered:** security fixes, bug fixes, and the review of incoming issues and pull requests.
- **Not promised:** new features, new platforms or new engine and provider versions. The roadmap lists ideas,
  not commitments. Contributions on them are still welcome.

**Taking over.** Anyone interested can open an issue at any time. A new maintainer is expected to have had at
least one pull request merged here, and to agree to keep the MIT license and the compatibility between the two
repositories. The current maintainer then hands over the access needed to review, merge and release.

**On 31 August 2027**, this section is updated with one of these outcomes:

- a new maintainer has taken over, and is named here;
- the current maintainer extends the commitment, with a new end date;
- otherwise the project is archived: unreleased changes are published in a last release, the README says the
  project is no longer maintained, open issues are closed with an explanation, and the repository becomes
  read-only. The code stays available under the MIT license, so anyone can fork it.
