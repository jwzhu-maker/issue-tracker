# Issue tracker: copyright and licensing notice

Copyright (C) 2026 JW Zhu (https://github.com/jwzhu-maker)

Original source: https://github.com/jwzhu-maker/issue-tracker

This program is free software: you can redistribute it and/or modify it under
the terms of the GNU Affero General Public License, version 3 only
(SPDX: `AGPL-3.0-only`), as published by the Free Software Foundation, with the
additional terms below. The full license text is in [LICENSE](LICENSE).

This program is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.

## What this means in practice

- You may use, copy, modify and share this software free of charge.
- If you share it, or a modified version, you must share the complete source
  code under the same license.
- If you run a modified version so that other people use it over a network,
  such as a hosted website, you must offer those users the complete source code
  of your modified version under the same license (license section 13).
- You must keep this notice and the attribution below, and mark your changes.

This summary is for convenience. The license text and the additional terms below
are what apply.

## Additional terms under section 7 of the license

These terms are permitted by section 7(b) and 7(c) of the GNU Affero General
Public License version 3 and apply to this program and every work based on it.

1. **Attribution (section 7(b)).** Every copy and every modified version must
   keep this `NOTICE.md` file, the copyright notice above and the following
   author attribution, in the source code and in any documentation provided with
   it:

   > Based on Issue tracker by JW Zhu — https://github.com/jwzhu-maker/issue-tracker

   If a modified version displays Appropriate Legal Notices, as defined in
   section 0 of the license, or an "about", credits or license screen, that
   screen must also show this attribution.

2. **Marking modified versions (section 7(c)).** A modified version must be
   marked in a reasonable way as different from the original, for example by a
   note stating that it was changed and when. It must not be presented as the
   original or as made or endorsed by the original author.

## Other licensing terms

The copyright holder can license this program under terms other than the GNU
Affero General Public License, for example for a closed-source or proprietary
product or service. Any such license is valid only if it is given in writing by
the copyright holder. Without one, the GNU Affero General Public License and the
additional terms above apply. To ask, contact the copyright holder through
https://github.com/jwzhu-maker.

## Third-party components

Files from other projects keep their own licenses. These include
`vendor/shadcn-tailwind-4.13.0.css` (see
`vendor/shadcn-tailwind-4.13.0.LICENSE.md`) and the npm packages listed in
`package.json` and `package-lock.json`.

The browser Markdown bundle includes markdown-it, DOMPurify and their runtime
dependencies. Their license notices are included in the generated module.

The demo statistics export bundles `fflate` and `write-excel-file` on demand.
The generated browser module includes both MIT licenses.

The browser SHA-256 implementation in `public/vendor/sha256.js` comes from
`@noble/hashes` 1.8.0 and uses the MIT license in
`public/vendor/sha256.LICENSE.txt`.
