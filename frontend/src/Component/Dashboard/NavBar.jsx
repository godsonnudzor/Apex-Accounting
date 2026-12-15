import { useState } from "react";
import { useAuth } from "../../context/auth";

const NavBar = () => {
  const { user, selectCompany } = useAuth();
  const [error, setError] = useState("");

  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-3 bg-teal-700 px-5 py-3 text-white">
      <div>
        <p className="text-sm font-semibold">{user?.company?.name || "Apex ERP"}</p>
        <p className="text-xs">Welcome, {user?.name || "Employee"}</p>
      </div>
      {user?.companies?.length > 1 ? (
        <label className="flex items-center gap-2 text-sm">
          Company
          <select
            className="rounded border border-white/40 bg-teal-800 px-2 py-1 text-white"
            value={user.companyId}
            onChange={async (event) => {
              setError("");
              try {
                await selectCompany(event.target.value);
              } catch (switchError) {
                setError(switchError.message);
              }
            }}
          >
            {user.companies.map((company) => (
              <option value={company.id} key={company.id}>
                {company.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button className="rounded bg-teal-600 px-4 py-2 text-sm hover:bg-teal-800">
        Logout
      </button>
      {error ? <p role="alert" className="w-full text-sm">{error}</p> : null}
    </div>
  )
}

export default NavBar
