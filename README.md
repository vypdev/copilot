# Guarded approval gate canary

Synthetic GitHub branch-protection experiment for vypdev/copilot#1140.
It contains no application code, private cases, model input, or secrets.

The probe observes GitHub's required-check and native-review behavior on
one unchanged PR head. The canary branch is never a release target.

This line exists only to open the repaired synthetic PR.
