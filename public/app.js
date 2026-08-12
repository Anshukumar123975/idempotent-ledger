const serverStatus = document.getElementById("serverStatus");

const accountForm = document.getElementById("accountForm");
const transferForm = document.getElementById("transferForm");
const balanceForm = document.getElementById("balanceForm");

const accountResult = document.getElementById("accountResult");
const transferResult = document.getElementById("transferResult");
const balanceResult = document.getElementById("balanceResult");

const activity = document.getElementById("activity");


// --------------------------------------------------
// Utility
// --------------------------------------------------

function showResult(element, data, success = true) {
    element.classList.remove("hidden");
    element.classList.toggle("success", success);
    element.classList.toggle("error", !success);

    element.textContent = JSON.stringify(data, null, 2);
}


function addActivity(message) {
    const item = document.createElement("div");

    item.className = "activity-item";

    item.textContent = message;

    if (
        activity.children.length === 1 &&
        activity.children[0].textContent === "No activity yet."
    ) {
        activity.innerHTML = "";
    }

    activity.prepend(item);
}


// --------------------------------------------------
// Health Check
// --------------------------------------------------

async function checkServer() {

    try {

        const response = await fetch("/health");

        if (!response.ok) {
            throw new Error("Server unavailable");
        }

        serverStatus.textContent = "Server Online";

        serverStatus.classList.remove("offline");
        serverStatus.classList.add("online");

    } catch (error) {

        serverStatus.textContent = "Server Offline";

        serverStatus.classList.remove("online");
        serverStatus.classList.add("offline");
    }
}


// --------------------------------------------------
// Create Account
// --------------------------------------------------

accountForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const name =
        document.getElementById("accountName").value.trim();

    const type =
        document.getElementById("accountType").value;

    try {

        const response = await fetch("/accounts", {

            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                name,
                type
            })

        });

        const data = await response.json();

        showResult(
            accountResult,
            data,
            response.ok
        );

        if (response.ok) {

            addActivity(
                `Account created: ${data.account.name}`
            );

            accountForm.reset();
        }

    } catch (error) {

        showResult(
            accountResult,
            {
                error: "Could not connect to server"
            },
            false
        );
    }
});


// --------------------------------------------------
// Transfer
// --------------------------------------------------

transferForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const sourceAccountId =
        document.getElementById("sourceAccount").value.trim();

    const destinationAccountId =
        document.getElementById("destinationAccount").value.trim();

    const amountRupees =
        Number(
            document.getElementById("transferAmount").value
        );

    const idempotencyKey = document.getElementById("idempotencyKey").value.trim();
    /*
        Frontend accepts rupees.

        Backend expects paise.

        Example:

        ₹500
        ↓
        50000 paise
    */

    const amountPaise =
        Math.round(amountRupees * 100);

    try {

        const response = await fetch("/transfers", {

            method: "POST",

            headers: {
                "Content-Type": "application/json",
                "Idempotency-Key": idempotencyKey
            },

            body: JSON.stringify({

                sourceAccountId,

                destinationAccountId,

                amount: amountPaise

            })

        });

        const data = await response.json();

        showResult(
            transferResult,
            data,
            response.ok
        );

        if (response.ok) {

            addActivity(
                `Transfer completed: ₹${amountRupees}`
            );

            transferForm.reset();
        }

    } catch (error) {

        showResult(
            transferResult,
            {
                error: "Could not connect to server"
            },
            false
        );
    }
});


// --------------------------------------------------
// Balance
// --------------------------------------------------

balanceForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    const accountId =
        document.getElementById("balanceAccount").value.trim();

    try {

        const response = await fetch(
            `/accounts/${accountId}/balance`
        );

        const data = await response.json();

        if (response.ok) {
            const rupees = data.balance / 100;

            showResult(
                balanceResult,
                {
                    accountId: data.accountId,
                    balance: `₹${rupees.toFixed(2)}`,
                    rawBalancePaise: data.balance,
                    currency: data.currency
                },
                true
            );
        } 
        else {
            showResult(
                balanceResult,
                data,
                false
            );
        }
    } catch (error) {

        showResult(
            balanceResult,
            {
                error: "Could not connect to server"
            },
            false
        );
    }
});


// --------------------------------------------------
// Initialisation
// --------------------------------------------------

checkServer();