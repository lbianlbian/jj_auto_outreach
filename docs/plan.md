# Plan

This document is to stay human-written and a source for agents to connect to the linear mcp server to populate it with tasks. Coding agents are more than welcome to suggest tasks to add/modify/remove. When writing the tasks in Linear, provide:
- Title
- Description
- Status (e.g., To Do, In Progress, Done)
- Priority (e.g., High, Medium, Low)

## Done
- Project Proposal
- Technical Specs
- Exploration of and familiarization with shovels.ai
- research of using AI to write emails
- connect to linear
- set up clasp
- Refactor ingestion/ to use google apps script
- set up email sending functionality (includes making the email template)
- bad emails check: flag if email address was discovered to be bad after sending or if dns lookup on domain shows issues 
- set up kill switch, both on ingesting emails and sending them
- set up google apps script cron job
- set up html dashboard
- organize files into folders to improve extensibility
- dry run mode using Logger.log or console.log to show filled in templates and verify accuracy before actually sending, probably want to use fake data for this too to avoid using real shovels.ai credits
- filter correct electricians and general contractors on types of projects where they would be lighting fixture purchasers
- implement logging of JSONs of responses from shovels in google drive maybe
- research presence of a gmail email should override "too large" classification
    - 2026-11-20_TN_gc_yn3L3bl0fe HVAC but they were classified as too large yet had gmail/yahoo emails
    - also why are they duplicated and how did an HVAC contractor get through
- research missing shovels emails
    - a lot of emails are missing in Tennessee and there's never a situation where emails are present but primary_email is missing

## Next Up
- implement using an ensemble of shovels api keys and increase unit spend cap to 50
- research and refactor core project for extensibility beyond electricians and gcs, first trying funeral homes with the help of Hunter API
- next extension experiment, new bars with webscraping california alcohol board and letter sending API  
- potential future extensions: restaurants, short term rental management companies, wedding barns, house flippers (LLC filing permit), and beyond the goal of selling light fixtures so it's lead source and goal agnostic automated outreach

## Potential future work
- maybe save backlog of phone number, email, website, contractor names without primary emails GRL INVESTMENTS LLC for example can be reached at cordovahomeimprovement@outlook.com or rjslum@bellsouth.net found after searching online and arriving at facebook
- research using average job value as a threshold for "too large" instead of number of jobs
- set up sms text followups
- set up tracking replies to my outreach emails and automatically follow up on unanswered emails, would help because actual purchasing happens later even if decision on what to purchase happens early, automatically stop outreach/add to blocklist when someone replies to opt out
- email open tracker
- filter shovels.ai responses to verify electricians are actually electricians based on company name
- automatic emails when credits are about to run out
- kill switch functionality and edit template functionality in dashboard
- dynamically improve email template based on previous responses and data with AI
- enable terminal runs of GAS by setting up google cloud project optional
- remove dry run or dump output to google docs for ai chatting or maybe some easier to visualize template
- more detailed storage of past execution logs stored in google drive, access method for agents is google drive mcp server
- maybe need to implement skipping of states