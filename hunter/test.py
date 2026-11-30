import requests

DISCOVER_URL = "https://api.hunter.io/v2/discover?api_key=api key here"

payload = {
    "headquarters_location": {
        "include": [
            { "country": "US" }
        ],
        "exclude": [
            {"state": "HI"},
            {"state": "AK"},
            {"continent": "Europe"},
            {"continent": "Asia"},
            {"continent": "Africa"},
            {"continent": "South America"},
            {"continent": "Oceania"},
            {"continent": "Antarctica"}
        ]  # add an exclude for non US countries somehow
    },
    "headcount": [
        "1-10",
        "11-50",
        "51-200"
    ],
    "keywords": {
        "include": ["funeral", "mortuary"],
        "match": "any"
    },
    "company_lists": {
        "exclude": []  # numerical ids of lists
    }
}

resp = requests.post(DISCOVER_URL, json=payload).json()

data = resp["data"]

for company in data:
    print(company["domain"])

DOMAIN_SEARCH_URL = f"https://api.hunter.io/v2/domain-search?domain={data[0]['domain']}&api_key=api key here"

domain_search_resp = requests.get(DOMAIN_SEARCH_URL).json()
for email in domain_search_resp["data"]["emails"]:
    print(email["type"], email["decision_maker"], email["position"], email["value"])


# claude --resume 6f908c5b-b5d1-4b08-b7c2-caf41b5595ba
# build a list of the compmanies already found
# email the most confident email, preferably of the emails with type = personal and decision_maker=true and director/owner/chief keyword search returning true in position and from each domain search
# do 4 domain searches every day