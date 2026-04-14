@org-spec-003
Feature: Firebreak public build and release gating

  Scenario: Publish a stable package only after the declared matrix passes
    Given package "community/codex" declares support for "x86_64-linux" and "aarch64-linux"
    And trusted Firebreak builders have produced build records for both systems
    And the required validation has passed for both systems
    When the registry evaluates the package version for stable publication
    Then the system shall publish the version as a stable release
    And the system shall expose per-system build and validation records

  Scenario: Reject stable publication when the declared matrix is incomplete
    Given package "community/codex" declares support for "x86_64-linux" and "aarch64-linux"
    And trusted Firebreak builders have produced a passing build and validation record only for "x86_64-linux"
    When the registry evaluates the package version for stable publication
    Then the system shall reject stable publication
    And the system shall explain which declared systems are incomplete
