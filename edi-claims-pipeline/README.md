# EDI claims pipeline

An automated pipeline that reads HIPAA X12 claim files (837P) and payment files (835), checks them in five stages, and says which claims to accept or reject and why. Plain JavaScript with no dependencies.

![Demo of the pipeline catching mistakes in claim files](demo.gif)

[Watch the demo as a video](demo.mp4)

**All sample data is invented. Do not put real patient data in this tool or this repository.** It is a teaching project and has not been certified for production claims.

## Run it

You need Node 22 or newer.

```
npm test
npm run demo
npm run evaluate
node cli.js claims.txt payments.txt
```

If you give it a claim file and a payment file together, it also matches the payments to the claims. It exits with code 1 if anything is rejected or doesn't match, so it can gate a batch job.

For the web page, run `python -m http.server` in this folder and open http://localhost:8000.

## Design

| Stage | What it checks | If it fails |
|---|---|---|
| Parse | The ISA header and the separators it defines | File rejected, later stages skipped |
| Envelope | ISA/GS/ST nesting, control numbers, segment and set counts | File rejected |
| Structure | Required parts: provider, member ID, payer, diagnosis, service lines, dates | Claim rejected, or the file if a header is missing |
| Content | NPI check digit, real dates, code formats, diagnosis pointers, duplicate claim numbers | Claim rejected |
| Balance | 837: claim total equals its lines. 835: charge less adjustments equals paid, and payments add up to the total | Claim rejected, or the file if the payment total is wrong |

Three choices shape the design:

- **One bad claim doesn't block the rest.** Only problems with the file itself reject everything. Claims that share a claim number are all rejected, because the tool can't tell which one is right.
- **Money is counted in whole cents,** so rounding can't cause a false mismatch.
- **Findings name segments and claim numbers, never patient names or member IDs.** A test checks this.

## Results

`npm run evaluate` builds 200 invented files of five claims for each case. It accepts all 200 correct files and catches all 14 kinds of structural or arithmetic mistake in every file. It misses the 15th kind every time: a diagnosis that is valid but wrong.

Those catch rates are high because the rules and the mistakes were written together. They show that the rules work as designed, not how the pipeline would do on real claims.

## Limits

- It covers a subset of 837P and 835. It does not handle 837I, 837D, 834, 270/271 or 276/277, and it reads one interchange per file.
- It checks the format of ICD-10-CM, CPT and HCPCS codes, not whether the code exists or fits the patient.
- It does not read dependent patients, secondary payers or payer-specific rules, and it does not write 999 or 277CA acknowledgements.
