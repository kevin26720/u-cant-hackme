# Writeup: Digital Footprint: Metadata Mishap

> Generado automáticamente por IA — verificar antes de usar

## Vector de Ataque

Metadata analysis of a PDF file

## Herramientas Necesarias

- `pdfinfo`
- `exiftool`

## Pasos

### Reconnaissance

Download the PDF file from the server

```bash
curl http://target:80/document.pdf -o document.pdf
```

### Exploitation

Analyze the metadata of the PDF file using pdfinfo or exiftool

```bash
pdfinfo document.pdf
exiftool document.pdf
```

### Flag_capture

Find the flag hidden in the metadata

```bash
Look for the 'Subject' field in the metadata
```

## Flag

`CTF{leaked_by_john_doe}`

## Writeup Detallado

## Introduction
The challenge presents a PDF file with hidden metadata. The goal is to analyze the metadata and find the flag.
## Step 1: Download the PDF file
Use curl to download the PDF file from the server.
```bash
curl http://target:80/document.pdf -o document.pdf
```
## Step 2: Analyze the metadata
Use pdfinfo or exiftool to analyze the metadata of the PDF file.
```bash
pdfinfo document.pdf
exiftool document.pdf
```
## Step 3: Find the flag
Look for the 'Subject' field in the metadata to find the flag.
```plain
title: Confidential Document
author: John Doe
subject: CTF{leaked_by_john_doe}
```

