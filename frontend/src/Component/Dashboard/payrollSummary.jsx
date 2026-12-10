import { useEffect, useState } from "react";
import {
  FaBuilding,
  FaFileAlt,
  FaMoneyBillAlt,
  FaRegCheckCircle,
  FaUsers,
  FaHourglassHalf,
} from "react-icons/fa";
import { getApiUrl, readApiResponse, useAuth } from "../../context/auth";
import SummaryCards from "./SummaryCards";

const formatCurrency = (value, currency = "GHS") =>
  new Intl.NumberFormat(undefined, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(Number(value || 0));

const PayrollSummary = () => {
  const { user } = useAuth();
  const isAdmin = String(user?.role).toLowerCase() === "admin";
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadOverview = async () => {
      try {
        const response = await fetch(getApiUrl("/api/payroll/overview"), {
          credentials: "include",
        });
        const result = await readApiResponse(response);
        if (!response.ok) {
          throw new Error(result.message || "Unable to load payroll overview");
        }
        if (active) setOverview(result);
      } catch (loadError) {
        if (active) setError(loadError.message);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadOverview();
    return () => {
      active = false;
    };
  }, []);

  const leave = overview?.summary?.leave || {};
  const latestPayroll = overview?.summary?.latestPayroll;
  const currency = latestPayroll?.currency || "GHS";

  return (
    <div className="min-h-full p-6">
      <h3 className="text-2xl font-bold">Payroll Overview</h3>
      {error ? (
        <p className="mt-4 rounded bg-red-50 px-4 py-3 text-red-800" role="alert">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className="mt-6 text-sm text-slate-600">Loading payroll data...</p>
      ) : overview ? (
        <>
          {isAdmin ? (
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
              <SummaryCards
                icon={FaUsers}
                text="Total Employees"
                number={overview.summary.totalEmployees}
                colour="bg-blue-600"
              />
              <SummaryCards
                icon={FaBuilding}
                text="Total Departments"
                number={overview.summary.totalDepartments}
                colour="bg-yellow-600"
              />
              <SummaryCards
                icon={FaMoneyBillAlt}
                text="Latest Payroll Cost"
                number={
                  latestPayroll
                    ? formatCurrency(latestPayroll.employerCost, currency)
                    : "No payroll run"
                }
                colour="bg-red-600"
              />
            </div>
          ) : (
            <>
              {overview.employee ? (
                <section className="mt-6 rounded bg-white p-5 shadow">
                  <h4 className="text-lg font-semibold">My employee details</h4>
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <p><span className="text-slate-500">Name:</span> {overview.employee.name}</p>
                    <p><span className="text-slate-500">Email:</span> {overview.employee.email || "Not provided"}</p>
                    <p><span className="text-slate-500">Position:</span> {overview.employee.position || "Not assigned"}</p>
                    <p><span className="text-slate-500">Department:</span> {overview.employee.department || "Not assigned"}</p>
                  </div>
                </section>
              ) : (
                <p className="mt-6 rounded bg-amber-50 px-4 py-3 text-amber-900">
                  No employee profile is linked to your software account.
                </p>
              )}
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                <SummaryCards
                  icon={FaMoneyBillAlt}
                  text="My Latest Gross Pay"
                  number={
                    latestPayroll
                      ? formatCurrency(latestPayroll.grossPay, currency)
                      : "No payroll run"
                  }
                  colour="bg-teal-600"
                />
                <SummaryCards
                  icon={FaMoneyBillAlt}
                  text="My Latest Net Pay"
                  number={
                    latestPayroll
                      ? formatCurrency(latestPayroll.netPay, currency)
                      : "No payroll run"
                  }
                  colour="bg-blue-600"
                />
              </div>
            </>
          )}

          <section className="mt-10">
            <h3 className="text-center text-xl font-semibold">Leave Summary</h3>
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
              <SummaryCards
                icon={FaFileAlt}
                text="Leave Applied"
                number={leave.appliedFor || 0}
                colour="bg-teal-600"
              />
              <SummaryCards
                icon={FaRegCheckCircle}
                text="Leave Approved"
                number={leave.approved || 0}
                colour="bg-green-200"
              />
              <SummaryCards
                icon={FaHourglassHalf}
                text="Leave Pending"
                number={leave.pending || 0}
                colour="bg-yellow-600"
              />
              <SummaryCards
                icon={FaHourglassHalf}
                text="Leave Rejected"
                number={leave.rejected || 0}
                colour="bg-red-600"
              />
            </div>
          </section>

          {isAdmin ? (
            <section className="mt-10 rounded bg-white p-5 shadow">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xl font-semibold">Employee records</h3>
                <span className="text-sm text-slate-500">
                  Includes payroll-only profiles
                </span>
              </div>
              {overview.employees?.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-3">Employee</th>
                        <th className="px-3 py-3">Position</th>
                        <th className="px-3 py-3">Department</th>
                        <th className="px-3 py-3">Account type</th>
                        <th className="px-3 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.employees.map((employee) => (
                        <tr key={employee.id} className="border-t border-slate-100">
                          <td className="px-3 py-3">
                            <strong className="block">{employee.name}</strong>
                            <span className="text-xs text-slate-500">
                              {employee.email || "No software login"}
                            </span>
                          </td>
                          <td className="px-3 py-3">{employee.position || "-"}</td>
                          <td className="px-3 py-3">{employee.department || "-"}</td>
                          <td className="px-3 py-3">
                            {employee.account_type === "payroll_only"
                              ? "Payroll only"
                              : "Software user"}
                          </td>
                          <td className="px-3 py-3">
                            {employee.is_active ? "Active" : "Inactive"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-slate-500">
                  No employee records found.
                </p>
              )}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
};

export default PayrollSummary;
