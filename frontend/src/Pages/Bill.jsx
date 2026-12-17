import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "../App.css";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";

const today = new Date().toISOString().slice(0, 10);
const currency = "GHC";
const dateAfterDays = (date, days) => {
	const nextDate = new Date(`${date}T00:00:00Z`);
	nextDate.setUTCDate(nextDate.getUTCDate() + days);
	return nextDate.toISOString().slice(0, 10);
};
const initialBill = () => ({
	supplierId: "",
	date: today,
	reference: "",
	dueDate: dateAfterDays(today, 45),
	terms: "Net 45",
	taxRate: "0",
	discount: "0",
	memo: "",
	billReceived: true,
});

const newLine = () => ({
	amount: "",
	memo: "",
	ledgerAccountId: "",
	assetCode: "",
	assetName: "",
	assetCategory: "",
	assetSalvageValue: "0",
	assetUsefulLifeMonths: "",
});

const money = (value) => `${currency} ${Number(value || 0).toFixed(2)}`;

function Bill() {
	const location = useLocation();
	const navigate = useNavigate();
	const { hasPermission } = useAuth();
	const [bill, setBill] = useState(() => ({
		...initialBill(),
		supplierId: String(location.state?.supplierId || ""),
	}));
	const [billCurrency, setBillCurrency] = useState("GHS");
	const [documentType, setDocumentType] = useState("bill");
	const [savedBillId, setSavedBillId] = useState(null);
	const [editing, setEditing] = useState(false);
	const [saving, setSaving] = useState(false);
	const [lines, setLines] = useState([newLine(), newLine(), newLine()]);
	const [suppliers, setSuppliers] = useState([]);
	const [ledgerAccounts, setLedgerAccounts] = useState([]);
	const [lookupLoading, setLookupLoading] = useState(true);
	const [billLoading, setBillLoading] = useState(Boolean(location.state?.billId));
	const [lookupError, setLookupError] = useState("");
	const [activePanel, setActivePanel] = useState("Name");
	const [status, setStatus] = useState("");
	const canSaveBill = hasPermission("bills", editing ? "update" : "create");

	useEffect(() => {
		const loadBillLookups = async () => {
			const [supplierResponse, accountResponse, billsResponse] = await Promise.all([
				fetch(getApiUrl("/api/suppliers?includeInactive=true"), { credentials: "include" }),
				fetch(getApiUrl("/api/ledger/accounts"), { credentials: "include" }),
				location.state?.billId
					? fetch(getApiUrl("/api/supplier-bills"), { credentials: "include" })
					: Promise.resolve(null),
			]);
			const [supplierResult, accountResult, billsResult] = await Promise.all([
				readApiResponse(supplierResponse),
				readApiResponse(accountResponse),
				billsResponse ? readApiResponse(billsResponse) : Promise.resolve(null),
			]);
			if (!supplierResponse.ok) throw new Error(supplierResult.message || "Unable to load suppliers");
			if (!accountResponse.ok) throw new Error(accountResult.message || "Unable to load ledger accounts");
			if (billsResponse && !billsResponse.ok) {
				throw new Error(billsResult.message || "Unable to load supplier transactions");
			}
			setSuppliers(supplierResult.suppliers || []);
			setLedgerAccounts(
				(accountResult.accounts || []).filter(
					(account) =>
						account.account_type === "expense" ||
						(account.account_type === "asset" &&
							account.group_ledger?.toLowerCase() === "fixed assets"),
				),
			);
			if (billsResult) {
				const existingBill = (billsResult.bills || []).find(
					(item) => String(item.id) === String(location.state.billId),
				);
				if (!existingBill) throw new Error("Supplier transaction not found");
				setBill({
					supplierId: String(existingBill.supplier_id),
					date: existingBill.bill_date,
					reference: existingBill.reference || "",
					dueDate: existingBill.due_date || "",
					terms: existingBill.payment_terms || "",
					taxRate: existingBill.subtotal > existingBill.discount_amount
						? String(
							(Number(existingBill.tax_amount || 0) /
								(Number(existingBill.subtotal) - Number(existingBill.discount_amount))) * 100,
						)
						: "0",
					discount: String(existingBill.discount_amount || 0),
					memo: existingBill.memo || "",
					billReceived: existingBill.bill_received,
				});
				setBillCurrency(existingBill.currency || "GHS");
				setDocumentType(existingBill.document_type);
				setLines((existingBill.lines || []).map((line) => ({
					amount: String(line.amount),
					memo: line.memo || "",
					ledgerAccountId: line.ledger_account_id ? String(line.ledger_account_id) : "",
					assetCode: line.asset_code || "",
					assetName: line.asset_name || "",
					assetCategory: line.asset_category || "",
					assetSalvageValue: String(line.asset_salvage_value || 0),
					assetUsefulLifeMonths: line.asset_useful_life_months
						? String(line.asset_useful_life_months)
						: "",
				})));
				setSavedBillId(existingBill.id);
				setEditing(true);
			}
		};

		loadBillLookups()
			.catch((loadError) => setLookupError(loadError.message))
			.finally(() => {
				setLookupLoading(false);
				setBillLoading(false);
			});
	}, [location.state]);

	const subtotal = useMemo(
		() => lines.reduce((sum, line) => sum + Number(line.amount || 0), 0),
		[lines],
	);
	const discount = Math.min(subtotal, Number(bill.discount || 0));
	const taxable = subtotal - discount;
	const tax = taxable * (Number(bill.taxRate || 0) / 100);
	const total = taxable + tax;
	const selectedSupplier = suppliers.find((supplier) => String(supplier.id) === String(bill.supplierId));
	const isFixedAssetLine = (line) =>
		ledgerAccounts.some(
			(account) =>
				String(account.id) === String(line.ledgerAccountId) &&
				account.account_type === "asset" &&
				account.group_ledger?.toLowerCase() === "fixed assets",
		);
	const hasFixedAssetLines = editing && lines.some(isFixedAssetLine);

	const updateBill = (event) => {
		const { name, value, type, checked } = event.target;
		setBill((current) => ({
			...current,
			[name]: type === "checkbox" ? checked : value,
		}));
	};

	const selectSupplier = (event) => {
		const supplierId = event.target.value;
		const supplier = suppliers.find((item) => String(item.id) === String(supplierId));
		setBill((current) => ({
			...current,
			supplierId,
			terms: supplier?.payment_terms || current.terms,
		}));
		setBillCurrency(supplier?.currency || "GHS");
	};

	const updateLine = (index, event) => {
		const { name, value } = event.target;
		setLines((current) =>
			current.map((line, lineIndex) =>
				lineIndex === index ? { ...line, [name]: value } : line,
			),
		);
	};

	const notify = (message) => {
		setStatus(message);
		window.setTimeout(() => setStatus(""), 2400);
	};

	const clearBill = () => {
		setBill(initialBill());
		setBillCurrency("GHS");
		setDocumentType("bill");
		setSavedBillId(null);
		setEditing(false);
		setLookupError("");
		setLines([newLine(), newLine(), newLine()]);
		notify("Bill cleared");
	};

	const saveBill = async (afterSave = "stay") => {
		setSaving(true);
		setLookupError("");
		const enteredLines = lines.filter((line) => line.amount || line.memo);
		if (!bill.supplierId) {
			setLookupError("Select a supplier before saving this transaction.");
			setSaving(false);
			return;
		}
		if (!enteredLines.length || enteredLines.some((line) => Number(line.amount) <= 0)) {
			setLookupError("Each bill line needs an amount greater than zero.");
			setSaving(false);
			return;
		}
		if (
			documentType === "bill" &&
			enteredLines.some(
				(line) =>
					isFixedAssetLine(line) &&
					(!line.assetCode.trim() ||
						!line.assetName.trim() ||
						!line.assetCategory.trim() ||
						!line.assetUsefulLifeMonths ||
						Number(line.assetSalvageValue || 0) > Number(line.amount)),
			)
		) {
			setLookupError("Enter complete fixed asset details, and keep salvage value at or below purchase cost.");
			setSaving(false);
			return;
		}

		try {
			const response = await fetch(getApiUrl("/api/supplier-bills"), {
				method: "POST",
				credentials: "include",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					billId: editing ? savedBillId : null,
					supplierId: bill.supplierId,
					documentType,
					reference: bill.reference,
					billDate: bill.date,
					dueDate: bill.dueDate,
					paymentTerms: bill.terms,
					currency: editing ? billCurrency : selectedSupplier?.currency || "GHS",
					discountAmount: discount,
					taxAmount: tax,
					billReceived: bill.billReceived,
					memo: bill.memo,
					lines: enteredLines.map((line) => ({
						amount: Number(line.amount),
						memo: line.memo,
						ledgerAccountId: line.ledgerAccountId || null,
						assetCode: line.assetCode,
						assetName: line.assetName,
						assetCategory: line.assetCategory,
						assetSalvageValue: Number(line.assetSalvageValue || 0),
						assetUsefulLifeMonths: line.assetUsefulLifeMonths,
					})),
				}),
			});
			const result = await readApiResponse(response);
			if (!response.ok) throw new Error(result.message || "Unable to save supplier transaction");
			setSavedBillId(result.bill.id);
			notify(`${documentType === "credit" ? "Credit" : "Bill"} ${editing ? "updated" : "saved"} ${editing ? "in" : "to"} supplier transactions`);
			if (afterSave === "new") {
				const currentSupplierId = bill.supplierId;
				clearBill();
				setBill((current) => ({ ...current, supplierId: currentSupplierId }));
				notify("Transaction saved; ready for a new bill");
			}
			if (afterSave === "close") navigate(location.state?.returnTo || "/suppliersCenter");
		} catch (saveError) {
			setLookupError(saveError.message);
		} finally {
			setSaving(false);
		}
	};

	return (
		<main className="bill-app">
			<header className="bill-toolbar">
				<div className="bill-tabs">
					<button className="bill-tab active">Main</button>
					<button className="bill-tab">Reports</button>
				</div>
				<div className="bill-tools">
					<button onClick={() => notify("Saved transactions are listed in Supplier Center")}>Find</button>
					<button onClick={clearBill}>New</button>
					<button onClick={() => saveBill(editing ? "close" : "stay")} disabled={!canSaveBill || saving || billLoading}>{saving ? "Saving..." : editing ? "Update & Close" : "Save"}</button>
					<button onClick={clearBill} disabled={!hasPermission("bills", "delete")}>Delete</button>
					<button onClick={() => notify("Bill memorized")}>Memorise</button>
					<button onClick={() => window.print()}>Print</button>
					<button onClick={() => notify("Splits recalculated")}>Recalculate</button>
					<button onClick={() => navigate("/supplier-payments", { state: { supplierId: bill.supplierId } })}>Pay Bill</button>
				</div>
			</header>

			<div className="bill-switcher">
				<label><input type="radio" name="billType" checked={documentType === "bill"} disabled={editing} onChange={() => setDocumentType("bill")} /> Bill</label>
				<label><input type="radio" name="billType" checked={documentType === "credit"} disabled={editing} onChange={() => setDocumentType("credit")} /> Credit</label>
				<label className="received-check">
					<input name="billReceived" type="checkbox" checked={bill.billReceived} onChange={updateBill} /> Bill Received
				</label>
			</div>

			<div className="bill-layout">
				<section className="bill-sheet">
					<div className="bill-heading">
						<div>
							<Link className="bill-back" to={location.state?.returnTo || "/suppliersCenter"}>{editing ? "Back to report" : "Back to suppliers"}</Link>
							<h1>{documentType === "credit" ? "Supplier Credit" : "Bill"}</h1>
							<p>Record what your business owes and keep every split accounted for.</p>
						</div>
						<div className="bill-header-grid">
							<label>SUPPLIER
								<select name="supplierId" value={bill.supplierId} onChange={selectSupplier} disabled={editing}>
									<option value="">{lookupLoading ? "Loading suppliers..." : "Select supplier"}</option>
									{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
								</select>
							</label>
							<label>DATE<input name="date" type="date" value={bill.date} onChange={updateBill} /></label>
							<label>REF. NO.<input name="reference" value={bill.reference} onChange={updateBill} placeholder="Optional" /></label>
							<label>BILL DUE<input name="dueDate" type="date" value={bill.dueDate} onChange={updateBill} /></label>
							<label className="bill-address">ADDRESS<textarea value={selectedSupplier ? `${selectedSupplier.name}\n${selectedSupplier.billed_from || selectedSupplier.address || "Supplier account on file"}` : ""} readOnly placeholder="Supplier address" /></label>
							<label>TERMS<select name="terms" value={bill.terms} onChange={updateBill}><option>Due on receipt</option><option>Net 15</option><option>Net 30</option><option>Net 45</option></select></label>
						</div>
					</div>

					<div className="bill-section-bar"><strong>Bill items</strong><span>{money(subtotal)}</span><strong>Items</strong><span>{money(total)}</span></div>
					{hasFixedAssetLines ? (
						<p className="rounded bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
							This bill has posted fixed asset purchases. Its source transaction cannot be edited; use a supplier credit or correcting transaction.
						</p>
					) : null}
					<div className="bill-table" role="table" aria-label="Bill lines">
						<div className="bill-table-head" role="row"><span>LEDGER ACCOUNT</span><span>AMOUNT ({currency})</span><span>MEMO</span><span aria-label="remove column" /></div>
						{lines.map((line, index) => (
							<div className="bill-table-row" role="row" key={index}>
								<select name="ledgerAccountId" value={line.ledgerAccountId} onChange={(event) => updateLine(index, event)} aria-label={`Ledger account ${index + 1}`}>
									<option value="">Select expense or Fixed Assets ledger</option>
									{ledgerAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}
								</select>
								<input name="amount" type="number" min="0" step="0.01" value={line.amount} onChange={(event) => updateLine(index, event)} aria-label={`Amount ${index + 1}`} placeholder="0.00" />
								<input name="memo" value={line.memo} onChange={(event) => updateLine(index, event)} aria-label={`Memo ${index + 1}`} />
								<button aria-label={`Remove line ${index + 1}`} onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}>x</button>
								{documentType === "bill" && isFixedAssetLine(line) ? (
									<div className="col-span-4 grid gap-2 bg-amber-50 p-3 text-xs sm:grid-cols-5">
										<label className="font-semibold text-slate-700">Asset code
											<input required maxLength={50} name="assetCode" value={line.assetCode} onChange={(event) => updateLine(index, event)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
										</label>
										<label className="font-semibold text-slate-700">Asset name
											<input required maxLength={200} name="assetName" value={line.assetName} onChange={(event) => updateLine(index, event)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
										</label>
										<label className="font-semibold text-slate-700">Category
											<input required maxLength={100} name="assetCategory" value={line.assetCategory} onChange={(event) => updateLine(index, event)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
										</label>
										<label className="font-semibold text-slate-700">Useful life (months)
											<input required type="number" min="1" step="1" name="assetUsefulLifeMonths" value={line.assetUsefulLifeMonths} onChange={(event) => updateLine(index, event)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
										</label>
										<label className="font-semibold text-slate-700">Salvage value
											<input type="number" min="0" step="0.01" name="assetSalvageValue" value={line.assetSalvageValue} onChange={(event) => updateLine(index, event)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1" />
										</label>
									</div>
								) : null}
							</div>
						))}
					</div>
					<button className="bill-add-line" onClick={() => setLines((current) => [...current, newLine()])}>+ Add expense line</button>

					<div className="bill-bottom-grid">
						<label>MEMO<input name="memo" value={bill.memo} onChange={updateBill} placeholder="Internal note" /></label>
						<div className="bill-summary">
							<div><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
							<div><span>Discount</span><label><input name="discount" type="number" min="0" step="0.01" value={bill.discount} onChange={updateBill} /> {currency}</label></div>
							<div><span>Tax</span><label><input name="taxRate" type="number" min="0" step="0.1" value={bill.taxRate} onChange={updateBill} /> % <strong>{money(tax)}</strong></label></div>
							<div className="bill-total"><span>Total bill</span><strong>{money(total)}</strong></div>
						</div>
					</div>

					<div className="bill-footer-actions"><span>Exchange rate 1 GHC = <input defaultValue="1" aria-label="Exchange rate" /> GHC</span><div><button onClick={() => saveBill("close")} disabled={!canSaveBill || saving || billLoading || hasFixedAssetLines}>{editing ? "Update & Close" : "Save & Close"}</button><button className="bill-primary" onClick={() => saveBill(editing ? "stay" : "new")} disabled={!canSaveBill || saving || billLoading || hasFixedAssetLines}>{editing ? "Update" : "Save & New"}</button><button onClick={clearBill}>Clear</button></div></div>
				</section>

				<aside className="bill-sidebar">
					<div className="bill-side-tabs"><button className={activePanel === "Name" ? "selected" : ""} onClick={() => setActivePanel("Name")}>Name</button><button className={activePanel === "Transaction" ? "selected" : ""} onClick={() => setActivePanel("Transaction")}>Transaction</button></div>
					{activePanel === "Name" ? <><div className="bill-side-block"><h2>SUMMARY</h2><p>{selectedSupplier?.name || "No supplier selected"}</p><strong>{money(total)}</strong><small>Due {bill.dueDate || "not set"}</small></div><div className="bill-side-block"><h2>TRANSACTION</h2><p>{savedBillId ? `Saved transaction #${savedBillId}` : "Not saved"}</p></div><div className="bill-side-block"><h2>NOTES</h2><p className="side-muted">{bill.memo || "No notes entered."}</p></div></> : <div className="bill-side-block"><h2>TRANSACTION DETAILS</h2><p className="side-muted">{savedBillId ? `Transaction #${savedBillId}` : "Save the bill to create transaction details."}</p></div>}
				</aside>
			</div>
			{lookupError ? <div className="bill-error" role="alert">{lookupError}</div> : null}
			{status ? <div className="bill-toast">{status}</div> : null}
		</main>
	);
}

export default Bill;
