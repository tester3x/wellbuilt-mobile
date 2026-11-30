# Level evidence and Chord setup

Mike reviewed154 and removed the routine source wording as unnecessary:
Last load already supplies the anchor and age. Only exceptional provisional
pulls and unverified tank setup are displayed. Rate age does not imply the
last-known rate is invalid after downtime; no rate age row is displayed.
Evidence is persisted in the
existing local snapshot and requires no extra request, subscription or timer.
Projection math, offline operation, raw observations and historical rates are
unchanged. Unverified tank setups display an explicit warning.

Backend review at dashboard dd6e5a6058e055148627aea0bf10406a5f082573:
local projections only read the snapshot; they do not submit observations.
Provisional watchdog quantity/time is excluded from AFR and recovery-window
training. Inventory conservation rejects unverified quantities. An intentional
existing exception permits bounded estimated *interior times* with verified
quantities, and separately labelled estimated-time overnight endpoints; these
are not fabricated level evidence. Four actual backend suites passed56 tests:
flowWindows, effectiveFlow, inventoryProduction and overnightProduction.
No backend code changed or function deployed for this review.

Shared haulers: a negative unexplained recovery is not proof of a load's
quantity, time or company. No synthetic load was inserted. New observations
may anchor tracking; complete-capture inventory balance must not be assumed
for these pads. Positive recovery alone also cannot prove no intervening haul.
Learning reliable production requires complete withdrawal capture or clean
intervals with observed endpoints and known tank calibration.

Mike authorized Chord Energy on LG and the Chord route with MAVERICK FED CTB
(API33-105-06145-00-00, PatchCMD2998a1ff-1838-43ec-bdd6-8edaf9fa0adb)
and ICEMAN FED CTB(API33-105-06185-00-00,
PatchCMD10137226-17e3-4ba7-b1b0-74124bde1928).
They are distinct from existing Montana Maverick. Iceman's3x600bbl/30ft
configuration comes from PatchCMD; equalization and bank calibration remain
unverified. Maverick dimensions and both sites' current levels/rates remain
unknown. Company operator append and new configs independently read back.
No pull/receipt/history or driver permission was changed. Private exact setup
receipt: C:/dev/release-artifacts/chord-setup-receipt-20261129.json.

Native S24 validation and signed build receipt will be recorded after build.
The Fold is out of scope and remains untouched.

155 was reserved but its build was stopped before release after Mike requested
removing rate-age notices as well. No155 APK was installed.156 carries the
final simplified display. The155 reservation remains consumed and unchanged.
