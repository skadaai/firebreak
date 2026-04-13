@org-spec-002
Feature: Firebreak public package publication

  Scenario: Publish a public package with complete provenance
    Given the author controls namespace "acme"
    And the package root contains a visible Firebreak recipe
    And the package points to a visible Git repository and exact commit
    When the author runs "firebreak publish"
    Then the system shall show the normalized source closure before final submission
    And the system shall show the resulting source digest
    And the system shall create a signed publication record

  Scenario: Reject a public package with incomplete provenance
    Given the package recipe is present
    But the package does not provide a visible repository URL and exact commit
    When the author runs "firebreak publish"
    Then the system shall reject the publication
    And the system shall explain which provenance fields are missing
