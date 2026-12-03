# Kenya geography

The app looks up locations in its offline copy of the Kenya electoral hierarchy. The **Subcounty** picker uses electoral constituencies. The **Location** picker lists the named areas, principally sub-locations, in the published ward descriptions.

- The 47 counties and 290 constituencies use [Open Admin Data](https://github.com/open-admin-data/kenya-administrative-divisions), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Ward labels use the [electoral ward table compiled by Patrick Kiage](https://github.com/pkiage/data-Kenya-Counties-Constituencies-Wards). Location options were extracted from the [published IEBC ward schedule](https://cdn2.f-cdn.com/files/download/153414651/county%20constituencies%20and%20wards.pdf), matched to the ward within its county, and reduced to selectable names. The Waso entry is from ward 0672 on page 78.
- The directory is an offline snapshot of the published boundary schedule. It does not use the Firebase export or query an IEBC service at runtime.
