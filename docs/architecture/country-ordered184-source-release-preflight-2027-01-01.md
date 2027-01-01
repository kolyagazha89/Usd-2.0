# Exact ordered 183 → 184 migration source append (source review only)

The reviewed predecessor is the exact 183 SQL tree with canonical ordered identity
`dd2e0f6fba58ca413685ea0a9eb0b07456537d866c25d04c2709e0c7a269b9f6`. The
candidate is exactly 184 rows, identity
`e6735b126f2fc44b2b78ff1bb6b57d9e7f0807956a808c1dca919c1345066541`.
Rows are ordered [migration name, Git file mode, Git blob SHA1, byte SHA256].
The only append is `20270101004000_country_sanction_title_retention`, mode
`100644`, blob `af320be9a042ecc4b2c58ea2d720df4ef4492c33`, SHA256
`7a3944a5261709ca3b9d98c36c49897780507362c87977e6c17fb89bc333c3e5`.
All historical source rows and the exact migration lock are unchanged.

`deploy/home-pc/country-ordered184-source-preflight.py` independently checks
the existing 9781-byte predecessor helper against SHA256
`d064bbd8e1889deb6ef08f940974f744d5a7a21bb2fb95d7499a55e7db24d559` before
loading it. That helper pins its own base source. Both Prisma source trees
must contain only the known files: exact unchanged 183 schema (184 changes
SQL functions/triggers, not Prisma models), config, migration lock, production
seed and exact reviewed 183 test seed. Earlier exceptions are not reinterpreted.
Unreviewed mode, bytes, blob identity, count, order, additional source, nonregular
files, symlinks, or altered helper bytes fail closed. These are local source
comparisons, not immutable Git-tree or host attestation.

The optional normalized history file requires exactly the historical 154 frame
and every successive frame 155 through 184. The pinned predecessor validator
checks 154–183 including the exact resolved failed audit row and its successful
pair. The new checkpoint additionally verifies the exact 184 successful checksum,
strict boolean states (including the old audit row), the exact row set and
unchanged prior row digests. The existing pinned JSON parser caps input and
rejects duplicate fields, nonfinite constants, symlinks and changing files.
An arbitrary, self-generated normalized history may be structurally consistent:
this result is expressly not authenticated history, production verification,
restore proof or permission. No database or production host is contacted.

The append remains complex-reviewed SQL, not an ordinary rollback-compatible
additive step. The unmodified ordinary additive parser refuses its source.
Every release/activation/admission/rollback/production flag remains false,
including automatic combined 154→184 and automatic 183→184 authorization.
Destructive title provenance lifecycle, actual sporting correction and legal
policy are outside this source review. No executable migration path is provided.

## Verification command

From the repository containing the pinned predecessors, with local dedicated
source copies (not production data):

```bash
python deploy/home-pc/country-ordered184-source-preflight.py OLD_BACKEND NEW_BACKEND
USD_ORDERED184_OLD_BACKEND=/exact/local/183/backend \
USD_ORDERED184_NEW_BACKEND=/exact/local/184/backend \
python deploy/home-pc/test-country-ordered184-source-preflight.py -v
```

The optional argument `--normalized-history /local/normalized/checkpoints.json`
only checks the externally supplied checkpoint shape. Eleven tests passed on
the actual local exact 183 and 184 source trees with synthetic history maps:
source identity and every authority flag, count/order, changed bytes/mode/blob,
Prisma companion tampering and symlink refusal, normalized history set/booleans/prior
row integrity, unchanged ordinary-parser refusal, redacted CLI refusal and
pinned helper alteration. No workflow/runtime edits and no deployment.
