@org-spec-001
Feature: Firebreak package reference resolution

  Scenario: Resolve a canonical registry package reference
    Given the Firebreak registry contains package "firebreak/codex"
    When the operator runs "firebreak run firebreak/codex"
    Then the system shall resolve the reference as a registry package
    And the system shall not reinterpret the reference as a VCS source or local path

  Scenario: Resolve an explicit local path
    Given a local package root exists at "./examples/reviewer"
    When the operator runs "firebreak run ./examples/reviewer"
    Then the system shall resolve the reference as a local path
    And the system shall not reinterpret the reference as a registry package

  Scenario: Reject a bare name
    When the operator runs "firebreak run codex"
    Then the system shall reject the command with a diagnosable error
    And the system shall explain that bare names are not valid public package references
