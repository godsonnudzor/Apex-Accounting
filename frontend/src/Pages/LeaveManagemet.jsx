import { useCallback, useEffect, useState } from "react";
import { getApiUrl, readApiResponse, useAuth } from "../context/auth";

const initialForm = {
  leaveType: "Annual",
  startDate: "",
  endDate: "",
  reason: "",
};

const statusStyles = {
  pending: "bg-amber-100 text-amber-800",
  approved: "bg-emerald-100 text-emerald-800",
  rejected: "bg-red-100 text-red-800",
};

const formatDate = (date) =>
  new Date(`${date}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

const LeaveManagement = () => {
  const { user, hasPermission } = useAuth();
  const isAdmin = String(user?.role).toLowerCase() === "admin";
  const canCreate = hasPermission("leaveManagement", "create");
  const canReview =
    isAdmin || hasPermission("leaveManagement", "update");
  const [applications, setApplications] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [adminNotes, setAdminNotes] = useState({});
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [reviewingId, setReviewingId] = useState(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadApplications = useCallback(async () => {
    const response = await fetch(getApiUrl("/api/leave-applications"), {
      credentials: "include",
    });
    const result = await readApiResponse(response);
    if (!response.ok) {
      throw new Error(result.message || "Unable to load leave applications");
    }
    setApplications(result.applications || []);
  }, []);

  useEffect(() => {
    loadApplications()
      .catch((loadError) => setError(loadError.message))
      .finally(() => setLoading(false));
  }, [loadApplications]);

  const updateForm = (event) => {
    setForm((current) => ({
      ...current,
      [event.target.name]: event.target.value,
    }));
  };

  const submitApplication = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(getApiUrl("/api/leave-applications"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || "Unable to submit leave application");
      }
      setForm(initialForm);
      setMessage("Leave application submitted for administrator review.");
      await loadApplications();
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  };

  const reviewApplication = async (application, status) => {
    const action = status === "approved" ? "approve" : "reject";
    if (!window.confirm(`${action[0].toUpperCase()}${action.slice(1)} this leave application?`)) {
      return;
    }
    setReviewingId(application.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `${getApiUrl("/api/leave-applications")}?id=${encodeURIComponent(application.id)}`,
        {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status,
            adminNote: adminNotes[application.id] || "",
          }),
        },
      );
      const result = await readApiResponse(response);
      if (!response.ok) {
        throw new Error(result.message || "Unable to review leave application");
      }
      setMessage(`Leave application ${application.id} ${status}.`);
      await loadApplications();
    } catch (reviewError) {
      setError(reviewError.message);
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100 px-4 py-8 text-slate-900 md:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="mb-8">
          <p className="text-sm font-semibold uppercase tracking-wider text-teal-700">
            Employees
          </p>
          <h1 className="mt-1 text-3xl font-bold">Leave management</h1>
          <p className="mt-2 text-sm text-slate-600">
            {canReview
              ? "Review employee leave applications and record your decision."
              : "Submit a leave application and check its approval status."}
          </p>
        </header>

        {error ? (
          <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-red-800" role="alert">
            {error}
          </p>
        ) : null}
        {message ? (
          <p className="mb-4 rounded-lg bg-emerald-50 px-4 py-3 text-emerald-800" role="status">
            {message}
          </p>
        ) : null}

        {!isAdmin && canCreate ? (
          <form
            onSubmit={submitApplication}
            className="mb-8 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="mb-4 text-xl font-semibold">Apply for leave</h2>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="text-sm font-medium text-slate-700">
                Leave type
                <select
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-3 py-2"
                  name="leaveType"
                  value={form.leaveType}
                  onChange={updateForm}
                  required
                >
                  {["Annual", "Sick", "Personal", "Maternity/Paternity", "Unpaid", "Other"].map((type) => (
                    <option key={type} value={type}>{type}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">
                Start date
                <input
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                  type="date"
                  name="startDate"
                  value={form.startDate}
                  onChange={updateForm}
                  required
                />
              </label>
              <label className="text-sm font-medium text-slate-700">
                End date
                <input
                  className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                  type="date"
                  name="endDate"
                  value={form.endDate}
                  onChange={updateForm}
                  min={form.startDate || undefined}
                  required
                />
              </label>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Reason
              <textarea
                className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                name="reason"
                rows="3"
                maxLength="2000"
                value={form.reason}
                onChange={updateForm}
                required
              />
            </label>
            <button
              className="mt-4 rounded bg-teal-700 px-4 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              type="submit"
              disabled={submitting}
            >
              {submitting ? "Submitting..." : "Submit application"}
            </button>
          </form>
        ) : null}

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">
              {canReview ? "Employee applications" : "My applications"}
            </h2>
            <span className="text-sm text-slate-500">
              {applications.length} {applications.length === 1 ? "application" : "applications"}
            </span>
          </div>
          {loading ? (
            <p className="py-8 text-center text-slate-500">Loading applications...</p>
          ) : applications.length ? (
            <div className="space-y-4">
              {applications.map((application) => (
                <article
                  key={application.id}
                  className="rounded-lg border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      {canReview ? (
                        <p className="font-semibold">
                          {application.applicant?.name || application.applicant?.email || "Employee"}
                        </p>
                      ) : null}
                      <p className="font-medium text-slate-800">
                        {application.leave_type} · {formatDate(application.start_date)} – {formatDate(application.end_date)}
                      </p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusStyles[application.status] || "bg-slate-100 text-slate-700"}`}>
                      {application.status}
                    </span>
                  </div>
                  <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">
                    {application.reason}
                  </p>
                  {application.admin_note ? (
                    <p className="mt-3 rounded bg-slate-50 p-3 text-sm text-slate-700">
                      <strong>Administrator note:</strong> {application.admin_note}
                    </p>
                  ) : null}
                  {canReview && application.status === "pending" ? (
                    <div className="mt-4 border-t border-slate-100 pt-4">
                      <label className="block text-sm font-medium text-slate-700">
                        Decision note (optional)
                        <textarea
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-2"
                          rows="2"
                          maxLength="2000"
                          value={adminNotes[application.id] || ""}
                          onChange={(event) =>
                            setAdminNotes((current) => ({
                              ...current,
                              [application.id]: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className="rounded bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                          onClick={() => reviewApplication(application, "approved")}
                          disabled={reviewingId === application.id}
                        >
                          {reviewingId === application.id ? "Saving..." : "Approve"}
                        </button>
                        <button
                          type="button"
                          className="rounded bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                          onClick={() => reviewApplication(application, "rejected")}
                          disabled={reviewingId === application.id}
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {application.reviewer?.name && application.reviewed_at ? (
                    <p className="mt-3 text-xs text-slate-500">
                      Reviewed by {application.reviewer.name} on {formatDate(application.reviewed_at.slice(0, 10))}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-slate-500">
              {isAdmin ? "There are no leave applications yet." : "You have not submitted any leave applications."}
            </p>
          )}
        </section>
      </div>
    </main>
  );
};

export default LeaveManagement;
